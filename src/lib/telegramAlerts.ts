import "server-only";
import { prisma } from "./db";
import {
  DEFAULT_TELEGRAM_ALERTS_CONFIG,
  formatTelegramAlertMessage,
  maskTelegramToken,
  parseStoredTelegramConfig,
  validateTelegramConfig,
  type TelegramAlertEvent,
  type TelegramAlertsConfig,
} from "./telegramAlertsPure";

export * from "./telegramAlertsPure";

export const TELEGRAM_ALERTS_SETTING_KEY = "telegram_alerts";

export type ResolvedTelegramAlertsConfig = {
  enabled: boolean;
  chatId: string;
  effectiveChatId: string;
  events: TelegramAlertsConfig["events"];
  hasStoredToken: boolean;
  hasEnvToken: boolean;
  hasEnvChatId: boolean;
  maskedToken: string;
  updatedByAdminEmail: string | null;
  updatedAt: Date | null;
};

async function readRawTelegramSetting() {
  try {
    return await prisma.platformSetting.findUnique({
      where: { key: TELEGRAM_ALERTS_SETTING_KEY },
    });
  } catch (e) {
    console.error("[telegramAlerts] не удалось прочитать PlatformSetting", e);
    return null;
  }
}

async function resolveConfigWithSecrets() {
  const row = await readRawTelegramSetting();
  const stored = parseStoredTelegramConfig(row?.value);
  const envToken = (process.env.ADMIN_TELEGRAM_BOT_TOKEN ?? "").trim();
  const envChatId = (process.env.ADMIN_TELEGRAM_CHAT_ID ?? "").trim();
  const effectiveToken = stored.botToken || envToken;
  const effectiveChatId = stored.chatId || envChatId;

  return {
    row,
    stored,
    effectiveToken,
    effectiveChatId,
    hasStoredToken: Boolean(stored.botToken),
    hasEnvToken: Boolean(envToken),
    hasEnvChatId: Boolean(envChatId),
  };
}

/** Возвращает безопасную для UI конфигурацию (без сырого токена). */
export async function getTelegramAlertsConfig(): Promise<ResolvedTelegramAlertsConfig> {
  const r = await resolveConfigWithSecrets();
  return {
    enabled: r.stored.enabled,
    chatId: r.stored.chatId,
    effectiveChatId: r.effectiveChatId,
    events: r.stored.events,
    hasStoredToken: r.hasStoredToken,
    hasEnvToken: r.hasEnvToken,
    hasEnvChatId: r.hasEnvChatId,
    maskedToken: maskTelegramToken(r.effectiveToken),
    updatedByAdminEmail: r.row?.updatedByAdminEmail ?? null,
    updatedAt: r.row?.updatedAt ?? null,
  };
}

export async function saveTelegramAlertsConfig(
  input: {
    enabled: boolean;
    botToken?: string;
    clearToken?: boolean;
    chatId: string;
    events: TelegramAlertsConfig["events"];
  },
  adminEmail: string,
): Promise<void> {
  const current = await resolveConfigWithSecrets();
  const incomingToken = (input.botToken ?? "").trim();
  const nextStoredToken = input.clearToken
    ? ""
    : incomingToken
      ? incomingToken
      : current.stored.botToken;
  const nextStoredChatId = input.chatId.trim();

  const envToken = (process.env.ADMIN_TELEGRAM_BOT_TOKEN ?? "").trim();
  const envChatId = (process.env.ADMIN_TELEGRAM_CHAT_ID ?? "").trim();

  const check = validateTelegramConfig({
    enabled: input.enabled,
    botToken: nextStoredToken || envToken,
    chatId: nextStoredChatId || envChatId,
  });
  if (!check.ok) throw new Error(check.error);

  const nextConfig: TelegramAlertsConfig = {
    enabled: input.enabled,
    botToken: nextStoredToken,
    chatId: nextStoredChatId,
    events: {
      newCompany: Boolean(input.events.newCompany),
      passportUploaded: Boolean(input.events.passportUploaded),
      newInvoicePaid: Boolean(input.events.newInvoicePaid),
      blacklistHit: Boolean(input.events.blacklistHit),
      systemError: Boolean(input.events.systemError),
    },
  };

  await prisma.platformSetting.upsert({
    where: { key: TELEGRAM_ALERTS_SETTING_KEY },
    create: {
      key: TELEGRAM_ALERTS_SETTING_KEY,
      value: JSON.stringify(nextConfig),
      updatedByAdminEmail: adminEmail,
    },
    update: {
      value: JSON.stringify(nextConfig),
      updatedByAdminEmail: adminEmail,
    },
  });
}

async function postTelegramMessage(token: string, chatId: string, text: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(5000),
    });

    const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
    if (!res.ok || !data?.ok) {
      const desc = data?.description ? String(data.description) : `HTTP ${res.status}`;
      return { ok: false, error: `Telegram API: ${desc}` };
    }
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Сетевая ошибка";
    return { ok: false, error: msg.includes("timeout") || msg.includes("aborted") ? "Превышено время ожидания ответа Telegram (5 сек.)" : msg };
  }
}

/**
 * Безопасная отправка Telegram-уведомления админу (fire-and-forget).
 * Никогда не бросает исключений и не блокирует действия пользователей.
 */
export async function sendAdminTelegramAlert(
  event: TelegramAlertEvent,
  payload: Record<string, unknown> = {},
): Promise<void> {
  try {
    const cfg = await resolveConfigWithSecrets();
    if (!cfg.stored.enabled) return;
    if (!cfg.stored.events[event]) return;
    if (!cfg.effectiveToken || !cfg.effectiveChatId) return;

    const text = formatTelegramAlertMessage(event, payload);
    const result = await postTelegramMessage(cfg.effectiveToken, cfg.effectiveChatId, text);
    if (!result.ok) {
      console.error("[telegramAlerts] ошибка отправки события", event, result.error);
    }
  } catch (e) {
    console.error("[telegramAlerts] неожиданная ошибка при отправке", event, e);
  }
}

/** Отправка тестового сообщения из панели супер-админа. */
export async function sendTestTelegramAlert(adminEmail?: string): Promise<{ ok: boolean; error?: string }> {
  const cfg = await resolveConfigWithSecrets();
  if (!cfg.effectiveToken) {
    return { ok: false, error: "Не указан Bot Token — сохраните токен бота в форме выше" };
  }
  if (!cfg.effectiveChatId) {
    return { ok: false, error: "Не указан Chat ID — сохраните ID чата в форме выше" };
  }
  const check = validateTelegramConfig({
    enabled: true,
    botToken: cfg.effectiveToken,
    chatId: cfg.effectiveChatId,
  });
  if (!check.ok) return { ok: false, error: check.error };

  const text = formatTelegramAlertMessage("test", { adminEmail });
  return postTelegramMessage(cfg.effectiveToken, cfg.effectiveChatId, text);
}

export { DEFAULT_TELEGRAM_ALERTS_CONFIG };
