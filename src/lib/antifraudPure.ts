/** Антифрод платформы ГораСчёт: нормализация и сопоставление с чёрным списком (чистые функции без БД). */

export type AntifraudType = "PHONE" | "PASSPORT" | "INN";

export const ANTIFRAUD_TYPES: AntifraudType[] = ["PHONE", "PASSPORT", "INN"];

export const ANTIFRAUD_TYPE_LABEL: Record<AntifraudType, string> = {
  PHONE: "Телефон",
  PASSPORT: "Паспорт",
  INN: "ИНН",
};

export function isAntifraudType(v: unknown): v is AntifraudType {
  return v === "PHONE" || v === "PASSPORT" || v === "INN";
}

/** Телефон → только цифры; 8XXXXXXXXXX → 7XXXXXXXXXX; 9XXXXXXXXX → 79XXXXXXXXX. */
export function normalizePhone(raw: string | null | undefined): string {
  let d = (raw ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1);
  if (d.length === 10 && d.startsWith("9")) d = "7" + d;
  return d;
}

/** Паспорт → без пробелов и разделителей, буквы в верхнем регистре (цифры сохраняются). */
export function normalizePassport(raw: string | null | undefined): string {
  return (raw ?? "").toUpperCase().replace(/[^0-9A-ZА-ЯЁ]/g, "");
}

/** ИНН → только цифры. */
export function normalizeInn(raw: string | null | undefined): string {
  return (raw ?? "").replace(/\D/g, "");
}

export function normalizeByType(type: AntifraudType, raw: string | null | undefined): string {
  if (type === "PHONE") return normalizePhone(raw);
  if (type === "PASSPORT") return normalizePassport(raw);
  return normalizeInn(raw);
}

/** Проверка формата значения при добавлении в чёрный список. Возвращает текст ошибки или null. */
export function validateBlacklistValue(type: AntifraudType, normalized: string): string | null {
  if (!normalized) return "Укажите значение";
  if (type === "PHONE" && !/^\d{10,15}$/.test(normalized)) return "Неверный номер телефона";
  if (type === "PASSPORT" && (normalized.length < 6 || normalized.length > 20)) return "Неверный номер паспорта";
  if (type === "INN" && !/^(\d{10}|\d{12})$/.test(normalized)) return "ИНН должен содержать 10 или 12 цифр";
  return null;
}

export interface AntifraudQuery {
  phone?: string | null;
  passport?: string | null;
  inn?: string | null;
}

export interface BlacklistRowLike {
  type: string;
  normalizedValue: string;
  rawValue: string;
  reason: string;
  active: boolean;
}

export interface AntifraudEntry {
  type: AntifraudType;
  rawValue: string;
  reason: string;
}

export interface AntifraudResult {
  blocked: boolean;
  entry?: AntifraudEntry;
}

/** Пары (тип, нормализованное значение), по которым ищем совпадения. */
export function blacklistLookupPairs(q: AntifraudQuery): { type: AntifraudType; normalizedValue: string }[] {
  const out: { type: AntifraudType; normalizedValue: string }[] = [];
  const phone = normalizePhone(q.phone);
  const passport = normalizePassport(q.passport);
  const inn = normalizeInn(q.inn);
  if (phone.length >= 10) out.push({ type: "PHONE", normalizedValue: phone });
  if (passport.length >= 6) out.push({ type: "PASSPORT", normalizedValue: passport });
  if (inn.length === 10 || inn.length === 12) out.push({ type: "INN", normalizedValue: inn });
  return out;
}

/** Сопоставление с активными записями чёрного списка. Приоритет: телефон → паспорт → ИНН. */
export function matchBlacklist(rows: BlacklistRowLike[], q: AntifraudQuery): AntifraudResult {
  const pairs = blacklistLookupPairs(q);
  for (const p of pairs) {
    const hit = rows.find((r) => r.active && r.type === p.type && r.normalizedValue === p.normalizedValue);
    if (hit && isAntifraudType(hit.type)) {
      return { blocked: true, entry: { type: hit.type, rawValue: hit.rawValue, reason: hit.reason } };
    }
  }
  return { blocked: false };
}

/** Понятное сообщение для пользователя (без раскрытия причины из чёрного списка). */
export function antifraudMessage(entry: AntifraudEntry | undefined, action = "Действие недоступно"): string {
  const what =
    entry?.type === "PASSPORT" ? "паспортные данные" : entry?.type === "INN" ? "ИНН" : "номер телефона";
  return action + ": " + what + " находятся в чёрном списке платформы ГораСчёт. Если вы считаете это ошибкой, обратитесь в поддержку.";
}
