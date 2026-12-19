import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { loginFailed, loginThrottle } from "@/lib/auth";
import { ipFromHeaders } from "@/lib/ip";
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

const RESEND_COOLDOWN_MS = 60_000;
const NEUTRAL_MESSAGE =
  "Если аккаунт найден, введите код из Telegram (если он привязан) или один из сохранённых кодов восстановления. Если ничего не настроено — попросите владельца задать новый пароль в разделе «Сотрудники».";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as { identifier?: unknown; sendTelegram?: unknown } | null;
  const identifier = typeof body?.identifier === "string" ? body.identifier.trim() : "";
  if (!identifier) {
    return NextResponse.json({ error: "Укажите e-mail или телефон" }, { status: 400 });
  }

  const ip = ipFromHeaders(req.headers);
  const idKey = "reset-req:" + identifier.toLowerCase();
  const ipKey = "reset-req-ip:" + ip;
  if (loginThrottle(idKey) || loginThrottle(ipKey)) {
    return NextResponse.json({ error: "Слишком много попыток. Подождите 15 минут." }, { status: 429 });
  }
  // Каждый запрос (для существующих и несуществующих аккаунтов) учитывается в лимите
  loginFailed(idKey);
  loginFailed(ipKey);

  const wantTelegram = body?.sendTelegram === true;
  const user = await findActiveUserByIdentifier(identifier);

  if (user && wantTelegram) {
    const botToken = user.org.reminderTelegramToken?.trim() ?? "";
    const chatId = user.telegramChatId?.trim() ?? "";
    if (botToken && chatId) {
      const now = Date.now();
      const prevExpires = user.resetCodeExpiresAt?.getTime() ?? 0;
      const prevActive = prevExpires > now;
      const lastSentAt = prevExpires - RESET_CODE_TTL_MS;
      const cooldownPassed = !prevActive || now - lastSentAt >= RESEND_COOLDOWN_MS;
      if (cooldownPassed) {
        const code = generateSixDigitCode();
        await prisma.user.update({
          where: { id: user.id },
          data: {
            resetCodeHash: hashRecoveryToken(code),
            resetCodeExpiresAt: new Date(now + RESET_CODE_TTL_MS),
            // счётчик попыток сохраняется, пока предыдущий код не истёк
            ...(prevActive ? {} : { resetCodeAttempts: 0 }),
          },
        });
        await sendTelegramReminderMessage(
          botToken,
          chatId,
          `ГораСчёт (${user.org.name}): код для сброса пароля — ${code}. Действует 15 минут. Никому не сообщайте этот код.`,
        ).catch(() => null);
      }
    }
  }

  // Одинаковый ответ для любых аккаунтов — нельзя узнать, зарегистрирован ли e-mail/телефон
  return NextResponse.json({
    ok: true,
    canUseTelegram: true,
    telegramSent: wantTelegram,
    hasRecoveryCodes: true,
    message: wantTelegram
      ? "Если к аккаунту привязан Telegram, 6-значный код отправлен (повторно — не чаще раза в минуту). Код действует 15 минут."
      : NEUTRAL_MESSAGE,
  });
}
