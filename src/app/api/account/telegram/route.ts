import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { isValidTelegramChatId } from "@/lib/passwordRecovery";
import { sendTelegramReminderMessage } from "@/lib/paymentReminders";

export const dynamic = "force-dynamic";

export async function PATCH(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { telegramChatId?: unknown; sendTest?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Неверный запрос" }, { status: 400 });
  }

  const raw = typeof body.telegramChatId === "string" ? body.telegramChatId.trim() : "";
  if (raw && !isValidTelegramChatId(raw)) {
    return NextResponse.json(
      { error: "Telegram Chat ID должен содержать только цифры (например, 123456789)" },
      { status: 400 },
    );
  }

  await prisma.user.update({
    where: { id: u.id },
    data: { telegramChatId: raw || null },
  });
  await audit(u, "user.telegram_updated", "user", u.id, { configured: Boolean(raw) });

  let testSent = false;
  let testError: string | undefined;
  if (raw && body.sendTest === true && u.org.reminderTelegramToken) {
    const res = await sendTelegramReminderMessage(
      u.org.reminderTelegramToken,
      raw,
      `ГораСчёт: ваш Telegram успешно привязан к аккаунту ${u.email}. Сюда будут приходить одноразовые коды восстановления пароля.`,
    );
    testSent = res.ok;
    testError = res.error;
  }

  return NextResponse.json({
    ok: true,
    telegramChatId: raw || null,
    testSent,
    testError,
  });
}
