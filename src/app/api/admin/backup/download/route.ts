import { NextResponse } from "next/server";
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { prisma } from "@/lib/db";
import { getCurrentPlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { audit } from "@/lib/audit";
import { getBackupDir, isValidBackupFilename } from "@/lib/backups";

export const dynamic = "force-dynamic";

const execFileAsync = promisify(execFile);

function makeTimestampSlug(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  // МСК (UTC+3) для понятного имени файла
  const msk = new Date(date.getTime() + 3 * 3600_000);
  return (
    msk.getUTCFullYear() +
    pad(msk.getUTCMonth() + 1) +
    pad(msk.getUTCDate()) +
    "-" +
    pad(msk.getUTCHours()) +
    pad(msk.getUTCMinutes())
  );
}

async function logBackupDownload(admin: { id: string; email: string }, details: Record<string, unknown>) {
  try {
    const fallbackOrg = await prisma.organization.findFirst({
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    if (!fallbackOrg) return;
    await audit(
      { orgId: fallbackOrg.id, id: null },
      "admin.backup.download",
      "backup",
      null,
      {
        ...details,
        adminId: admin.id,
        adminEmail: admin.email,
        by: admin.email,
      },
    );
  } catch (e) {
    console.error("[backup/download] не удалось записать в журнал аудита", e);
  }
}

async function tryPgDumpGzip(): Promise<Buffer | null> {
  const dbUrl = (process.env.DATABASE_URL ?? "").trim();
  if (!dbUrl) return null;
  try {
    const { stdout } = await execFileAsync("pg_dump", ["--no-owner", "--no-acl", dbUrl], {
      maxBuffer: 128 * 1024 * 1024,
      timeout: 60_000,
      encoding: "buffer",
    });
    if (!stdout || stdout.length === 0) return null;
    return gzipSync(stdout, { level: 6 });
  } catch {
    return null;
  }
}

async function buildJsonSnapshotGzip(): Promise<Buffer> {
  const [
    organizations,
    users,
    billingPlans,
    subscriptionInvoices,
    clients,
    contracts,
    payments,
    applications,
    personAccounts,
    p2pDeals,
    p2pOffers,
    platformFeeAccruals,
    platformBlacklistEntries,
    systemAnnouncements,
    platformSettings,
    auditLogs,
  ] = await Promise.all([
    prisma.organization.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.user.findMany({
      select: {
        id: true,
        orgId: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        active: true,
        seeAllClients: true,
        canDelete: true,
        createdAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.billingPlan.findMany({ orderBy: { sortOrder: "asc" } }),
    prisma.subscriptionInvoice.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.client.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.contract.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.payment.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.application.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.personAccount.findMany({
      select: {
        id: true,
        publicId: true,
        phone: true,
        fullName: true,
        city: true,
        passport: true,
        verificationStatus: true,
        verificationNote: true,
        verifiedAt: true,
        blockedAt: true,
        blockReason: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { createdAt: "asc" },
    }),
    prisma.p2pDeal.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.p2pOffer.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.platformFeeAccrual.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.platformBlacklistEntry.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.systemAnnouncement.findMany({ orderBy: { createdAt: "asc" } }),
    prisma.platformSetting.findMany({
      select: { key: true, updatedByAdminEmail: true, updatedAt: true },
    }),
    prisma.auditLog.findMany({ orderBy: { createdAt: "desc" }, take: 2000 }),
  ]);

  const snapshot = {
    meta: {
      app: "ГораСчёт",
      format: "json-snapshot-v1",
      createdAt: new Date().toISOString(),
      note: "Снимок данных БД без хешей паролей, PIN, секретов 2FA, токенов и бинарных фото паспортов.",
      counts: {
        organizations: organizations.length,
        users: users.length,
        billingPlans: billingPlans.length,
        subscriptionInvoices: subscriptionInvoices.length,
        clients: clients.length,
        contracts: contracts.length,
        payments: payments.length,
        applications: applications.length,
        personAccounts: personAccounts.length,
        p2pDeals: p2pDeals.length,
        p2pOffers: p2pOffers.length,
        platformFeeAccruals: platformFeeAccruals.length,
        platformBlacklistEntries: platformBlacklistEntries.length,
        systemAnnouncements: systemAnnouncements.length,
        auditLogsIncluded: auditLogs.length,
      },
    },
    data: {
      organizations,
      users,
      billingPlans,
      subscriptionInvoices,
      clients,
      contracts,
      payments,
      applications,
      personAccounts,
      p2pDeals,
      p2pOffers,
      platformFeeAccruals,
      platformBlacklistEntries,
      systemAnnouncements,
      platformSettings,
      auditLogs,
    },
  };

  return gzipSync(Buffer.from(JSON.stringify(snapshot, null, 2), "utf8"), { level: 6 });
}

export async function GET(req: Request) {
  const admin = await getCurrentPlatformAdmin();
  if (!admin || !hasAdminPermission(admin.role, "system.manage")) {
    return NextResponse.json({ error: "Доступ только для супер-админа" }, { status: 403 });
  }

  const url = new URL(req.url);
  const requestedFile = (url.searchParams.get("file") ?? "").trim();

  // Если запрошен конкретный файл из смонтированного каталога бэкапов
  if (requestedFile) {
    if (!isValidBackupFilename(requestedFile)) {
      return NextResponse.json({ error: "Недопустимое имя файла резервной копии" }, { status: 400 });
    }
    const dir = getBackupDir();
    const fullPath = path.join(dir, requestedFile);
    try {
      const content = await readFile(fullPath);
      await logBackupDownload(admin, { format: "mounted-file", file: requestedFile, sizeBytes: content.length });
      const contentType = requestedFile.endsWith(".gz") ? "application/gzip" : "application/octet-stream";
      return new NextResponse(new Uint8Array(content), {
        status: 200,
        headers: {
          "Content-Type": contentType,
          "Content-Disposition": `attachment; filename="${requestedFile}"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch {
      return NextResponse.json({ error: "Файл резервной копии не найден" }, { status: 404 });
    }
  }

  const slug = makeTimestampSlug();

  // 1. Пробуем нативный pg_dump | gzip (если установлен postgresql-client)
  const sqlGz = await tryPgDumpGzip();
  if (sqlGz) {
    const filename = `goraschet-backup-${slug}.sql.gz`;
    await logBackupDownload(admin, { format: "pg_dump.sql.gz", file: filename, sizeBytes: sqlGz.length });
    return new NextResponse(new Uint8Array(sqlGz), {
      status: 200,
      headers: {
        "Content-Type": "application/gzip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  // 2. Надёжный fallback: сжатый JSON-снимок через Prisma
  const jsonGz = await buildJsonSnapshotGzip();
  const filename = `goraschet-snapshot-${slug}.json.gz`;
  await logBackupDownload(admin, { format: "prisma.json.gz", file: filename, sizeBytes: jsonGz.length });
  return new NextResponse(new Uint8Array(jsonGz), {
    status: 200,
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
