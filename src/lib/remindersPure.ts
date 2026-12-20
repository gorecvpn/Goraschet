export type ReminderKindCode = "UPCOMING" | "DUE_TODAY" | "GENTLE_OVERDUE";
export type ReminderChannelCode =
  | "TELEGRAM_AUTO"
  | "WHATSAPP_AUTO"
  | "WHATSAPP_MANUAL"
  | "TELEGRAM_MANUAL"
  | "SMS_COPY";

export interface ReminderTemplateVars {
  client: string;
  product: string;
  amount: string;
  date: string;
  remaining: string;
  company: string;
}

export const DEFAULT_TEMPLATE_UPCOMING =
  "Ассаляму алейкум, {client}! Напоминаем, что {date} запланирован ежемесячный платёж по рассрочке ({product}) в размере {amount} ₽. Остаток по договору: {remaining} ₽. С уважением, {company}.";

export const DEFAULT_TEMPLATE_DUE_TODAY =
  "Ассаляму алейкум, {client}! Сегодня ({date}) день планового платежа по рассрочке ({product}) — {amount} ₽. Если платёж уже внесён, просто проигнорируйте это сообщение. С уважением, {company}.";

export const DEFAULT_TEMPLATE_GENTLE_OVERDUE =
  "Ассаляму алейкум, {client}! Напоминаем о платеже по рассрочке ({product}) на сумму {amount} ₽ (плановая дата: {date}). Если возникли временные трудности, пожалуйста, свяжитесь с нами — всегда найдём удобное решение. С уважением, {company}.";

export const PAYMENT_REMINDER_KIND_LABEL: Record<ReminderKindCode, string> = {
  UPCOMING: "Скоро платёж",
  DUE_TODAY: "Сегодня платёж",
  GENTLE_OVERDUE: "Мягкое напоминание",
};

export const PAYMENT_REMINDER_CHANNEL_LABEL: Record<ReminderChannelCode, string> = {
  TELEGRAM_AUTO: "Telegram-бот",
  WHATSAPP_AUTO: "WhatsApp (авто)",
  WHATSAPP_MANUAL: "WhatsApp",
  TELEGRAM_MANUAL: "Telegram",
  SMS_COPY: "Скопирован текст",
};

export const REMINDER_TEMPLATE_VARS_HINT =
  "{client}, {product}, {amount}, {date}, {remaining}, {company}";

/** Ограничивает настройку «за сколько дней напоминать» в диапазоне 1..7 (по умолчанию 3). */
export function clampReminderDaysBefore(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return 3;
  const rounded = Math.round(value);
  if (rounded < 1) return 1;
  if (rounded > 7) return 7;
  return rounded;
}

/** Вежливое обращение к клиенту (имя и отчество, если ФИО из 2+ слов). */
export function getClientDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return parts.slice(1).join(" ");
  return parts[0] ?? "уважаемый клиент";
}

/** Форматирует сумму в копейках как строку рублей без символа «₽» (для подстановки перед «₽» в шаблоне). */
export function formatRubPlain(kopecks: number): string {
  const rub = kopecks / 100;
  const hasKopecks = kopecks % 100 !== 0;
  return rub.toLocaleString("ru-RU", {
    minimumFractionDigits: hasKopecks ? 2 : 0,
    maximumFractionDigits: hasKopecks ? 2 : 0,
  });
}

/** Подставляет переменные {client}, {product}, {amount}, {date}, {remaining}, {company} в шаблон. */
export function renderReminderTemplate(
  template: string,
  vars: ReminderTemplateVars
): string {
  const map: Record<string, string> = {
    client: vars.client,
    product: vars.product,
    amount: vars.amount,
    date: vars.date,
    remaining: vars.remaining,
    company: vars.company,
  };
  return template.replace(/\{(client|product|amount|date|remaining|company)\}/g, (match, key) =>
    key in map ? map[key] : match
  );
}

/** Выбирает шаблон компании или вежливый халяльный шаблон по умолчанию. */
export function pickReminderTemplate(
  org: {
    reminderTemplateUpcoming?: string | null;
    reminderTemplateDueToday?: string | null;
    reminderTemplateOverdue?: string | null;
  },
  kind: ReminderKindCode
): string {
  if (kind === "UPCOMING") {
    return org.reminderTemplateUpcoming?.trim() || DEFAULT_TEMPLATE_UPCOMING;
  }
  if (kind === "DUE_TODAY") {
    return org.reminderTemplateDueToday?.trim() || DEFAULT_TEMPLATE_DUE_TODAY;
  }
  return org.reminderTemplateOverdue?.trim() || DEFAULT_TEMPLATE_GENTLE_OVERDUE;
}

/** Нормализует российский номер телефона в формат 7XXXXXXXXXX для ссылок WhatsApp и Telegram. */
export function normalizeRuPhoneForMessenger(phone: string | null | undefined): string {
  let digits = (phone ?? "").replace(/\D/g, "");
  if (digits.length === 11 && digits.startsWith("8")) {
    digits = "7" + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("9")) {
    digits = "7" + digits;
  }
  return digits.length >= 10 ? digits : "";
}

/** Ссылка WhatsApp wa.me с предзаполненным вежливым текстом. */
export function buildWhatsAppUrl(phone: string | null | undefined, text: string): string {
  const digits = normalizeRuPhoneForMessenger(phone);
  const encoded = encodeURIComponent(text);
  return digits ? `https://wa.me/${digits}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
}

/** Универсальная ссылка «Поделиться в Telegram» (если телефон клиента неизвестен). */
export function buildTelegramShareUrl(text: string): string {
  return `https://t.me/share/url?url=&text=${encodeURIComponent(text)}`;
}

/** Ссылка Telegram по номеру телефона (+7XXXXXXXXXX) с готовым текстом или fallback на share-ссылку. */
export function buildTelegramPhoneUrl(phone: string | null | undefined, text: string): string {
  const digits = normalizeRuPhoneForMessenger(phone);
  if (!digits) return buildTelegramShareUrl(text);
  return `https://t.me/+${digits}?text=${encodeURIComponent(text)}`;
}

/** Возвращает календарную дату YYYY-MM-DD по московскому времени (Europe/Moscow). */
export function mskDateString(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Moscow",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** Возвращает календарную дату YYYY-MM-DD из Prisma @db.Date (UTC midnight) или строки YYYY-MM-DD. */
function dueDateString(dueDate: Date | string): string {
  if (typeof dueDate === "string") {
    return dueDate.slice(0, 10);
  }
  return dueDate.toISOString().slice(0, 10);
}

function utcDayMs(yyyyMmDd: string): number {
  const [y, m, d] = yyyyMmDd.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

/** Разница в календарных днях между dueDate и текущей датой по Москве (положительная — в будущем). */
export function daysUntilDueMsk(dueDate: Date | string, nowMsk: Date): number {
  const dueMs = utcDayMs(dueDateString(dueDate));
  const todayMs = utcDayMs(mskDateString(nowMsk));
  return Math.round((dueMs - todayMs) / 86400000);
}

/**
 * Классифицирует платёж для автоматического напоминания:
 * - просрочен (diff < 0) -> "GENTLE_OVERDUE"
 * - сегодня (diff === 0) -> "DUE_TODAY" (если onDueDay === true), иначе null
 * - ровно за daysBefore дней (diff === daysBefore && daysBefore > 0) -> "UPCOMING"
 * - иначе -> null
 */
export function classifyPaymentReminder(
  dueDate: Date | string,
  nowMsk: Date,
  daysBefore: number,
  onDueDay: boolean
): ReminderKindCode | null {
  const diff = daysUntilDueMsk(dueDate, nowMsk);
  if (diff < 0) return "GENTLE_OVERDUE";
  if (diff === 0) return onDueDay ? "DUE_TODAY" : null;
  if (daysBefore > 0 && diff === daysBefore) return "UPCOMING";
  return null;
}

/**
 * Классифицирует платёж для списка на странице /reminders (ближайшие windowDays дней + сегодня + просроченные).
 */
export function classifyPaymentWindow(
  dueDate: Date | string,
  nowMsk: Date,
  windowDays = 7
): ReminderKindCode | null {
  const diff = daysUntilDueMsk(dueDate, nowMsk);
  if (diff < 0) return "GENTLE_OVERDUE";
  if (diff === 0) return "DUE_TODAY";
  if (diff <= windowDays) return "UPCOMING";
  return null;
}

/** Детерминированный ключ идемпотентности для cron, чтобы не отправлять дважды в один день. */
export function buildAutoReminderDedupeKey(
  paymentId: string,
  kind: ReminderKindCode,
  mskDateStr: string
): string {
  return `${paymentId}:${kind}:${mskDateStr}`;
}

/** Уникальный ключ для ручных напоминаний (WhatsApp / Telegram / копирование / ручной запуск бота). */
export function buildManualReminderDedupeKey(
  paymentId: string,
  channel: ReminderChannelCode,
  nowMs: number = Date.now(),
  nonce: string = Math.random().toString(36).slice(2, 8)
): string {
  return `manual:${paymentId}:${channel}:${nowMs}:${nonce}`;
}


export type WhatsappProviderCode = "NONE" | "EVOLUTION" | "GREEN_API" | "WEBHOOK";

export const FZ230_HOUR_FROM = 10;
export const FZ230_HOUR_TO = 18;
export const FZ230_MAX_OVERDUE_PER_DAY = 2;

export function normalizeWhatsappProvider(raw: string | null | undefined): WhatsappProviderCode {
  const v = (raw ?? "").trim().toUpperCase();
  if (v === "EVOLUTION" || v === "GREEN_API" || v === "WEBHOOK") return v;
  return "NONE";
}

/** Возвращает текущий час по Москве (0..23). */
export function getMskHour(date: Date = new Date()): number {
  const h = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    hour: "2-digit",
    hour12: false,
  }).format(date);
  const parsed = Number.parseInt(h, 10);
  return Number.isFinite(parsed) ? parsed % 24 : 0;
}

/**
 * Проверка разрешённого окна времени по 230-ФЗ (10:00–18:00 МСК).
 * Вне этого окна автоматические напоминания о просрочке не отправляются.
 */
export function isWithin230FzWindow(date: Date = new Date()): boolean {
  const hour = getMskHour(date);
  return hour >= FZ230_HOUR_FROM && hour < FZ230_HOUR_TO;
}

/** Маскирует секретный токен в тексте ошибки или лога. */
export function maskSecretInText(text: string, secret?: string | null): string {
  const s = secret?.trim();
  if (!s) return text;
  return text.split(s).join("[REDACTED]");
}

/** Детерминированный ключ дедупликации для автонапоминаний WhatsApp. */
export function buildAutoWhatsappReminderDedupeKey(
  paymentId: string,
  kind: ReminderKindCode,
  mskDateStr: string
): string {
  return `${paymentId}:${kind}:${mskDateStr}:wa`;
}
