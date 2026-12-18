import { NextResponse } from "next/server";
import { runReminders } from "@/lib/reminders";
import { runDuePaymentReminders } from "@/lib/paymentReminders";
import { retryDueDeliveries } from "@/lib/webhooks";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

function isAuthorizedCron(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization");
  if (auth === "Bearer " + secret) return true;
  if (req.headers.get("x-cron-secret") === secret) return true;
  return false;
}

async function handle(req: Request) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const [reminders, telegramReminders, webhooks] = await Promise.all([
    runReminders(),
    runDuePaymentReminders(),
    retryDueDeliveries(),
  ]);
  // чистим истёкшие сессии и старые ключи идемпотентности
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.idempotencyRecord.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86400000) } } });
  return NextResponse.json({ reminders, telegramReminders, webhooksRetried: webhooks });
}

export const GET = handle;
export const POST = handle;
