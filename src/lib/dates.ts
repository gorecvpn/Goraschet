// Работа с датами без времени: храним как полночь UTC.
export const APP_TZ = process.env.APP_TIMEZONE || "Europe/Moscow";

export function parseDate(s: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) throw new Error("Неверная дата: " + s);
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (d.getUTCMonth() !== +m[2] - 1) throw new Error("Неверная дата: " + s);
  return d;
}

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayDate(tz: string = APP_TZ, now: Date = new Date()): Date {
  const s = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  return parseDate(s);
}

/** Прибавить месяцы; 31 января + 1 месяц = 28/29 февраля. */
export function addMonths(d: Date, months: number, anchorDay?: number): Date {
  const day = anchorDay ?? d.getUTCDate();
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + months;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(day, lastDay)));
}

export function addDays(d: Date, days: number): Date {
  return new Date(d.getTime() + days * 86400000);
}

export function diffDays(later: Date, earlier: Date): number {
  return Math.round((later.getTime() - earlier.getTime()) / 86400000);
}

export function startOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
}

export function endOfMonth(d: Date): Date {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0));
}

export function formatDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  return x.toISOString().slice(0, 10).split("-").reverse().join(".");
}

export function formatDateTime(d: Date): string {
  return new Intl.DateTimeFormat("ru-RU", { timeZone: APP_TZ, dateStyle: "short", timeStyle: "short" }).format(d);
}
