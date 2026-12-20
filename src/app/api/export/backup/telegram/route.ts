import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { sendOrgBackupToTelegram } from "@/lib/backup";

export const dynamic = "force-dynamic";
export const maxDuration = 180;

const lastManual = new Map<string, number>();

export async function POST() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ ok: false, error: "Требуется вход" }, { status: 401 });
  if (u.role !== "OWNER") return NextResponse.json({ ok: false, error: "Доступно только владельцу компании" }, { status: 403 });
  const prev = lastManual.get(u.orgId) ?? 0;
  const wait = 60000 - (Date.now() - prev);
  if (wait > 0) {
    return NextResponse.json({ ok: false, error: "Подождите " + Math.ceil(wait / 1000) + " с перед повторной отправкой" }, { status: 429 });
  }
  lastManual.set(u.orgId, Date.now());
  const result = await sendOrgBackupToTelegram(u.orgId, { id: u.id, name: u.name, email: u.email });
  await audit(u, "backup.telegram_send", "organization", u.orgId, { ok: result.ok });
  return NextResponse.json(result, { status: result.ok ? 200 : 400 });
}
