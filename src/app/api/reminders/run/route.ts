import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runDuePaymentReminders } from "@/lib/paymentReminders";
import { runReminders } from "@/lib/reminders";

export const dynamic = "force-dynamic";

export async function POST() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const [telegram, whatsapp] = await Promise.all([
    runDuePaymentReminders({ orgId: u.orgId }),
    runReminders({ orgId: u.orgId }),
  ]);

  await audit(u, "reminders.manual_run", "organization", u.orgId, {
    checked: telegram.checked,
    sentTelegram: telegram.sent,
    skippedTelegram: telegram.skipped,
    failedTelegram: telegram.failed,
    whatsappCreated: whatsapp.created,
  });

  return NextResponse.json({
    ok: true,
    checked: telegram.checked,
    sentTelegram: telegram.sent,
    skippedTelegram: telegram.skipped,
    failedTelegram: telegram.failed,
    whatsappCreated: whatsapp.created,
    whatsappSent: whatsapp.sent,
    whatsappSkipped: whatsapp.skipped,
    ranAt: new Date().toISOString(),
  });
}
