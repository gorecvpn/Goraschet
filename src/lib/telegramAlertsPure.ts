export type TelegramAlertEvent =
  | "newCompany"
  | "passportUploaded"
  | "newInvoicePaid"
  | "blacklistHit"
  | "systemError";

export type TelegramAlertEventsConfig = Record<TelegramAlertEvent, boolean>;

export type TelegramAlertsConfig = {
  enabled: boolean;
  botToken: string;
  chatId: string;
  events: TelegramAlertEventsConfig;
};

export const TELEGRAM_ALERT_EVENTS: {
  key: TelegramAlertEvent;
  label: string;
  description: string;
}[] = [
  {
    key: "newCompany",
    label: "Новая компания",
    description: "Самостоятельная регистрация новой организации на платформе",
  },
  {
    key: "passportUploaded",
    label: "Паспорт на проверке",
    description: "Пользователь /me загрузил фото паспорта для верификации",
  },
  {
    key: "newInvoicePaid",
    label: "Оплачен счёт",
    description: "Счёт за подписку компании отмечен оплаченным",
  },
  {
    key: "blacklistHit",
    label: "Срабатывание чёрного списка",
    description: "Антифрод заблокировал операцию по телефону, паспорту или ИНН",
  },
  {
    key: "systemError",
    label: "Системные ошибки",
    description: "Критические ошибки и сбои фоновых задач платформы",
  },
];

export const DEFAULT_TELEGRAM_ALERTS_CONFIG: TelegramAlertsConfig = {
  enabled: false,
  botToken: "",
  chatId: "",
  events: {
    newCompany: true,
    passportUploaded: true,
    newInvoicePaid: true,
    blacklistHit: true,
    systemError: true,
  },
};

/** Маскирует токен Telegram-бота: 123456:•••ABCD (никогда не возвращает исходный секрет). */
export function maskTelegramToken(token: string | null | undefined): string {
  const clean = (token ?? "").trim();
  if (!clean) return "";
  const colonIdx = clean.indexOf(":");
  if (colonIdx > 0) {
    const botId = clean.slice(0, colonIdx);
    const secret = clean.slice(colonIdx + 1);
    if (secret.length <= 4) return `${botId}:•••`;
    return `${botId}:•••${secret.slice(-4)}`;
  }
  if (clean.length <= 6) return "•••";
  return `${clean.slice(0, 3)}•••${clean.slice(-4)}`;
}

/** Экранирование HTML для безопасного вывода в Telegram (parse_mode: HTML). */
export function escapeTelegramHtml(input: unknown): string {
  const str = input == null ? "" : String(input);
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

/** Разбор сохранённого JSON конфигурации с безопасными значениями по умолчанию. */
export function parseStoredTelegramConfig(raw: string | null | undefined): TelegramAlertsConfig {
  if (!raw) {
    return {
      ...DEFAULT_TELEGRAM_ALERTS_CONFIG,
      events: { ...DEFAULT_TELEGRAM_ALERTS_CONFIG.events },
    };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<TelegramAlertsConfig> & {
      events?: Partial<Record<TelegramAlertEvent, unknown>>;
    };
    return {
      enabled: Boolean(parsed.enabled),
      botToken: typeof parsed.botToken === "string" ? parsed.botToken.trim() : "",
      chatId: typeof parsed.chatId === "string" ? parsed.chatId.trim() : "",
      events: {
        newCompany:
          typeof parsed.events?.newCompany === "boolean"
            ? parsed.events.newCompany
            : DEFAULT_TELEGRAM_ALERTS_CONFIG.events.newCompany,
        passportUploaded:
          typeof parsed.events?.passportUploaded === "boolean"
            ? parsed.events.passportUploaded
            : DEFAULT_TELEGRAM_ALERTS_CONFIG.events.passportUploaded,
        newInvoicePaid:
          typeof parsed.events?.newInvoicePaid === "boolean"
            ? parsed.events.newInvoicePaid
            : DEFAULT_TELEGRAM_ALERTS_CONFIG.events.newInvoicePaid,
        blacklistHit:
          typeof parsed.events?.blacklistHit === "boolean"
            ? parsed.events.blacklistHit
            : DEFAULT_TELEGRAM_ALERTS_CONFIG.events.blacklistHit,
        systemError:
          typeof parsed.events?.systemError === "boolean"
            ? parsed.events.systemError
            : DEFAULT_TELEGRAM_ALERTS_CONFIG.events.systemError,
      },
    };
  } catch {
    return {
      ...DEFAULT_TELEGRAM_ALERTS_CONFIG,
      events: { ...DEFAULT_TELEGRAM_ALERTS_CONFIG.events },
    };
  }
}

const CHAT_ID_RE = /^(-?\d{5,20}|@[a-zA-Z][a-zA-Z0-9_]{3,})$/;
const BOT_TOKEN_RE = /^\d{5,20}:[A-Za-z0-9_-]{15,}$/;

export function validateTelegramConfig(cfg: {
  enabled?: boolean;
  botToken?: string;
  chatId?: string;
}): { ok: true } | { ok: false; error: string } {
  const token = (cfg.botToken ?? "").trim();
  const chatId = (cfg.chatId ?? "").trim();

  if (chatId && !CHAT_ID_RE.test(chatId)) {
    return {
      ok: false,
      error: "Неверный формат Chat ID: укажите числовой ID (например, 123456789 или -1001234567890) либо @username канала",
    };
  }

  if (token && !BOT_TOKEN_RE.test(token)) {
    return {
      ok: false,
      error: "Неверный формат Bot Token: ожидается строка вида 123456789:AAH...",
    };
  }

  if (cfg.enabled) {
    if (!token) {
      return { ok: false, error: "Чтобы включить уведомления, укажите Bot Token (или задайте ADMIN_TELEGRAM_BOT_TOKEN)" };
    }
    if (!chatId) {
      return { ok: false, error: "Чтобы включить уведомления, укажите Chat ID (или задайте ADMIN_TELEGRAM_CHAT_ID)" };
    }
  }

  return { ok: true };
}

function formatMskTimestamp(date: Date): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      timeZone: "Europe/Moscow",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date) + " МСК";
  } catch {
    return date.toISOString();
  }
}

const BLACKLIST_TYPE_RU: Record<string, string> = {
  PHONE: "Телефон",
  PASSPORT: "Паспорт",
  INN: "ИНН",
};

/** Формирует аккуратное русское HTML-сообщение для Telegram-бота платформы «ГораСчёт». */
export function formatTelegramAlertMessage(
  event: TelegramAlertEvent | "test",
  payload: Record<string, unknown> = {},
  now: Date = new Date(),
): string {
  const ts = formatMskTimestamp(now);
  const e = escapeTelegramHtml;

  switch (event) {
    case "newCompany": {
      const lines = [
        "🏢 <b>ГораСчёт · Новая компания</b>",
        `Компания: <b>${e(payload.orgName ?? "Без названия")}</b>`,
      ];
      if (payload.ownerName) lines.push(`Владелец: ${e(payload.ownerName)}`);
      if (payload.email) lines.push(`E-mail: <code>${e(payload.email)}</code>`);
      if (payload.phone) lines.push(`Телефон: <code>${e(payload.phone)}</code>`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }

    case "passportUploaded": {
      const sideLabel =
        payload.side === "main"
          ? "Разворот с фото"
          : payload.side === "registration"
            ? "Страница прописки"
            : String(payload.side ?? "Фото паспорта");
      const statusNote = payload.bothUploaded
        ? "Оба фото загружены — ожидает проверки"
        : "Загружена 1 сторона паспорта";
      const lines = [
        "🪪 <b>ГораСчёт · Паспорт на проверке</b>",
        `Пользователь: <b>${e(payload.fullName || "Без имени")}</b>`,
      ];
      if (payload.phone) lines.push(`Телефон: <code>${e(payload.phone)}</code>`);
      lines.push(`Сторона: ${e(sideLabel)}`);
      lines.push(`Статус: ${e(statusNote)}`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }

    case "newInvoicePaid": {
      const amount =
        typeof payload.amountRub === "number"
          ? `${payload.amountRub.toLocaleString("ru-RU")} ₽`
          : payload.amountRub
            ? `${e(payload.amountRub)} ₽`
            : "—";
      const lines = [
        "💳 <b>ГораСчёт · Оплачен счёт подписки</b>",
        `Компания: <b>${e(payload.orgName ?? "—")}</b>`,
        `Счёт: <code>${e(payload.number ?? "—")}</code> · Сумма: <b>${e(amount)}</b>`,
      ];
      if (payload.planCode || payload.periodMonths) {
        lines.push(`Тариф: ${e(payload.planCode ?? "—")} · Период: ${e(payload.periodMonths ?? 1)} мес.`);
      }
      if (payload.adminEmail) lines.push(`Подтвердил: ${e(payload.adminEmail)}`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }

    case "blacklistHit": {
      const typeRu = BLACKLIST_TYPE_RU[String(payload.type ?? "")] ?? String(payload.type ?? "Запись");
      const lines = [
        "🛡 <b>ГораСчёт · Срабатывание чёрного списка</b>",
        `Тип: <b>${e(typeRu)}</b> · Значение: <code>${e(payload.value ?? "—")}</code>`,
      ];
      if (payload.reason) lines.push(`Причина: ${e(payload.reason)}`);
      if (payload.context) lines.push(`Операция: ${e(payload.context)}`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }

    case "systemError": {
      const lines = [
        "🚨 <b>ГораСчёт · Системная ошибка</b>",
        `Источник: <b>${e(payload.source ?? "Платформа")}</b>`,
      ];
      if (payload.message) lines.push(`Ошибка: <code>${e(String(payload.message).slice(0, 500))}</code>`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }

    case "test": {
      const lines = [
        "✅ <b>ГораСчёт · Тестовое уведомление</b>",
        "Telegram-алерты панели супер-админа подключены и работают корректно.",
      ];
      if (payload.adminEmail) lines.push(`Отправил: ${e(payload.adminEmail)}`);
      lines.push(`Время: ${e(ts)}`);
      return lines.join("\n");
    }
  }
}
