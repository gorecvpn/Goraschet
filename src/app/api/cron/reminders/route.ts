import { NextResponse } from "next/server";
import { runReminders } from "@/lib/reminders";
import { retryDueDeliveries } from "@/lib/webhooks";
import { prisma } from "@/lib/db";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== "Bearer " + secret) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const reminders = await runReminders();
  const webhooks = await retryDueDeliveries();
  // чистим истёкшие сессии и старые ключи идемпотентности
  await prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } });
  await prisma.idempotencyRecord.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 2 * 86400000) } } });
  return NextResponse.json({ reminders, webhooksRetried: webhooks });
}

export const GET = handle;
export const POST = handle;
