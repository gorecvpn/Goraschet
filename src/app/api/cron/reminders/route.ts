import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runReminders } from "@/lib/reminders";
import { runDuePaymentReminders } from "@/lib/paymentReminders";
import { runMorningDigest } from "@/lib/morningDigest";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization");
  const candidate = auth?.startsWith("Bearer ") ? auth.slice(7) : (req.headers.get("x-cron-secret") ?? "");
  if (!candidate) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(candidate);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [reminders, telegramReminders, morningDigest] = await Promise.all([
    runReminders(),
    runDuePaymentReminders(),
    runMorningDigest().catch((err) => ({ checked: 0, sent: 0, skipped: 0, failed: 1, error: err instanceof Error ? err.message : String(err) })),
  ]);
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  return NextResponse.json({
    ok: true,
    reminders,
    telegramReminders,
    morningDigest,
    ranAt: new Date().toISOString(),
  });
}

export async function POST(req: Request) {
  return handle(req);
}

export async function GET(req: Request) {
  return handle(req);
}
