import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loginFailed, loginThrottle } from "@/lib/auth";
import { normalizePhone } from "@/lib/normalize";
import {
  RESET_CODE_TTL_MS,
  generateSixDigitCode,
  hashRecoveryToken,
} from "@/lib/passwordRecovery";
import { sendTelegramReminderMessage } from "@/lib/paymentReminders";

export const dynamic = "force-dynamic";

async function findActiveUserByIdentifier(identifier: string) {
  const trimmed = identifier.trim();
  if (!trimmed) return null;
  if (trimmed.includes("@")) {
    return prisma.user.findFirst({
      where: { email: trimmed.toLowerCase(), active: true },
      include: { org: { select: { name: true, reminderTelegramToken: true } } },
    });
  }
  const phone = normalizePhone(trimmed);
  if (!phone) return null;
  return prisma.user.findFirst({
    where: { phone, active: true },
    include: { org: { select: { name: true, reminderTelegramToken: true } } },
  });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { identifier?: unknown; sendTelegram?: unknown } | null;
  const identifier = typeof body?.identifier === "string" ? body.identifier.trim() : "";
  if (!identifier) {
    return NextResponse.json({ error: "Укажите e-mail или телефон" }, { status: 400 });
  }

  const throttleKey = "reset-req:" + identifier.toLowerCase();
  if (loginThrottle(throttleKey)) {
    return NextResponse.json(
      { error: "Слишком много попыток. Подождите 15 минут." },
      { status: 429 },
    );
  }

  const user = await findActiveUserByIdentifier(identifier);
  if (!user) {
    loginFailed(throttleKey);
    return NextResponse.json({
      ok: true,
      canUseTelegram: false,
      telegramSent: false,
      hasRecoveryCodes: false,
      message:
        "Если аккаунт найден и к нему привязаны коды восстановления или Telegram, вы можете ввести код ниже.",
    });
  }

  const botToken = user.org.reminderTelegramToken?.trim() ?? "";
  const chatId = user.telegramChatId?.trim() ?? "";
  const canUseTelegram = Boolean(botToken && chatId);
  const hasRecoveryCodes = user.recoveryCodeHashes.length > 0;

  let telegramSent = false;
  let telegramError: string | undefined;

  if (body?.sendTelegram === true && canUseTelegram) {
    const code = generateSixDigitCode();
    const hash = hashRecoveryToken(code);
    const expiresAt = new Date(Date.now() + RESET_CODE_TTL_MS);

    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetCodeHash: hash,
        resetCodeExpiresAt: expiresAt,
        resetCodeAttempts: 0,
      },
    });

    const sent = await sendTelegramReminderMessage(
      botToken,
      chatId,
      `ГораСчёт (${user.org.name}): код для сброса пароля — ${code}. Действует 15 минут. Никому не сообщайте этот код.`,
    );
    telegramSent = sent.ok;
    if (!sent.ok) telegramError = sent.error;
  }

  return NextResponse.json({
    ok: true,
    canUseTelegram,
    telegramSent,
    telegramError,
    hasRecoveryCodes,
    message: telegramSent
      ? "6-значный код отправлен в ваш Telegram. Он действует 15 минут."
      : canUseTelegram
        ? "Можно отправить 6-значный код в Telegram или использовать одноразовый код восстановления."
        : hasRecoveryCodes
          ? "Введите один из сохранённых кодов восстановления и задайте новый пароль."
          : "У этого аккаунта не настроены коды восстановления и Telegram. Если вы сотрудник — попросите владельца задать новый пароль в разделе «Сотрудники».",
  });
}
