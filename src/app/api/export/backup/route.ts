import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { buildOrgBackup, maybeCompressBackup } from "@/lib/backup";
import { buildOrgBackup1cBuffer, buildOrgBackupExcelBuffer } from "@/lib/backupFormats";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const format = (new URL(req.url).searchParams.get("format") || "json").toLowerCase();
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }
  const { snapshot, counts, orgCode } = await buildOrgBackup(u.orgId, { id: u.id, name: u.name, email: u.email });
  const slug = String(orgCode || u.orgId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || "org";
  const day = new Date().toISOString().slice(0, 10);

  if (format === "xlsx" || format === "1c") {
    const isX = format === "xlsx";
    const rawBuf = isX ? await buildOrgBackupExcelBuffer(snapshot) : buildOrgBackup1cBuffer(snapshot);
    const baseName = "goraschet-backup-" + (isX ? "" : "1c-") + slug + "-" + day + (isX ? ".xlsx" : ".xml");
    const baseMime = isX ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" : "application/xml; charset=utf-8";
    const packed = maybeCompressBackup(rawBuf, baseName, baseMime);
    await audit(u, isX ? "backup.xlsx_download" : "backup.1c_download", "organization", u.orgId, {
      clients: counts.clients,
      contracts: counts.contracts,
      payments: counts.payments,
      compressed: packed.compressed,
    });
    return new NextResponse(new Uint8Array(packed.buf), {
      status: 200,
      headers: {
        "Content-Type": packed.mime,
        "Content-Disposition": 'attachment; filename="' + packed.filename + '"',
        "Cache-Control": "no-store",
      },
    });
  }

  const rawJson = Buffer.from(JSON.stringify(snapshot, null, 2), "utf8");
  const packedJson = maybeCompressBackup(
    rawJson,
    "goraschet-backup-" + day + ".json",
    "application/json; charset=utf-8",
  );
  await audit(u, "backup.json_download", "organization", u.orgId, {
    clients: counts.clients,
    contracts: counts.contracts,
    payments: counts.payments,
    compressed: packedJson.compressed,
  });
  return new NextResponse(new Uint8Array(packedJson.buf), {
    status: 200,
    headers: {
      "Content-Type": packedJson.mime,
      "Content-Disposition": 'attachment; filename="' + packedJson.filename + '"',
      "Cache-Control": "no-store",
    },
  });
}
