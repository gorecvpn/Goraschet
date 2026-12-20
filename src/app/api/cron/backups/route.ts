import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { prisma } from "@/lib/db";
import { isOrgBackupDue, sendOrgBackupToTelegram } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 600;

function safeEq(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization") ?? "";
  if (safeEq(auth, "Bearer " + secret)) return true;
  const x = req.headers.get("x-cron-secret") ?? "";
  return safeEq(x, secret);
}

async function handle(req: Request) {
  if (!isAuthorizedCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const now = new Date();
  const orgs = await prisma.organization.findMany({
    where: { backupTelegramEnabled: true },
    select: { id: true, backupTelegramEnabled: true, backupTelegramSchedule: true, backupTelegramHour: true, lastTelegramBackupAt: true },
  });
  const due = orgs.filter((o) => isOrgBackupDue(o, now));
  let sent = 0;
  let failed = 0;
  for (const o of due) {
    try {
      const r = await sendOrgBackupToTelegram(o.id, null);
      if (r.ok) sent++; else failed++;
    } catch {
      failed++;
    }
  }
  return NextResponse.json({ ok: true, enabled: orgs.length, due: due.length, sent, failed });
}

export const GET = handle;
export const POST = handle;
