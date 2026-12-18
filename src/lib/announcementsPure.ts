/** Системные баннеры и уведомления платформы ГораСчёт (чистые функции без БД). */

export type AnnouncementLevel = "INFO" | "SUCCESS" | "WARNING" | "DANGER";
export type AnnouncementAudience = "ALL" | "COMPANIES" | "ME";
export type AnnouncementSurface = "COMPANIES" | "ME";
export type AnnouncementStatus = "active" | "scheduled" | "finished" | "disabled";

export const ANNOUNCEMENT_LEVELS: AnnouncementLevel[] = ["INFO", "SUCCESS", "WARNING", "DANGER"];
export const ANNOUNCEMENT_AUDIENCES: AnnouncementAudience[] = ["ALL", "COMPANIES", "ME"];

export const ANNOUNCEMENT_LEVEL_LABEL: Record<AnnouncementLevel, string> = {
  INFO: "Информация",
  SUCCESS: "Успех",
  WARNING: "Предупреждение",
  DANGER: "Важно",
};

export const ANNOUNCEMENT_AUDIENCE_LABEL: Record<AnnouncementAudience, string> = {
  ALL: "Все",
  COMPANIES: "Только компании",
  ME: "Только кабинет /me",
};

export const ANNOUNCEMENT_STATUS_LABEL: Record<AnnouncementStatus, string> = {
  active: "Активен",
  scheduled: "Запланирован",
  finished: "Завершён",
  disabled: "Выключен",
};

export function isAnnouncementLevel(v: unknown): v is AnnouncementLevel {
  return typeof v === "string" && (ANNOUNCEMENT_LEVELS as string[]).includes(v);
}

export function isAnnouncementAudience(v: unknown): v is AnnouncementAudience {
  return typeof v === "string" && (ANNOUNCEMENT_AUDIENCES as string[]).includes(v);
}

export function normalizeLevel(v: string | null | undefined): AnnouncementLevel {
  return isAnnouncementLevel(v) ? v : "INFO";
}

export function normalizeAudience(v: string | null | undefined): AnnouncementAudience {
  return isAnnouncementAudience(v) ? v : "ALL";
}

type DateLike = Date | string | null | undefined;

function toTime(v: DateLike): number | null {
  if (v == null || v === "") return null;
  const t = v instanceof Date ? v.getTime() : new Date(v).getTime();
  return Number.isFinite(t) ? t : null;
}

export type ScheduleLike = {
  active: boolean;
  startsAt?: DateLike;
  endsAt?: DateLike;
};

/** Показывается ли объявление прямо сейчас: включено, начало уже наступило, окончание ещё не прошло. */
export function isAnnouncementVisibleNow(item: ScheduleLike, now: Date = new Date()): boolean {
  if (item.active !== true) return false;
  const n = now.getTime();
  const s = toTime(item.startsAt);
  const e = toTime(item.endsAt);
  if (s != null && s > n) return false;
  if (e != null && e < n) return false;
  return true;
}

/** Статус объявления для админки. */
export function announcementStatus(item: ScheduleLike, now: Date = new Date()): AnnouncementStatus {
  if (item.active !== true) return "disabled";
  const n = now.getTime();
  const s = toTime(item.startsAt);
  const e = toTime(item.endsAt);
  if (e != null && e < n) return "finished";
  if (s != null && s > n) return "scheduled";
  return "active";
}

/** Подходит ли объявление для поверхности: кабинет компаний или кабинет /me. */
export function matchesAudience(itemAudience: string | null | undefined, surface: AnnouncementSurface): boolean {
  const a = normalizeAudience(itemAudience);
  return a === "ALL" || a === surface;
}

/**
 * Безопасная ссылка кнопки баннера: относительный путь «/...» (но не «//...»)
 * либо абсолютный http:// или https://. Всё остальное (javascript:, data:, mailto: и т.п.) отклоняется.
 */
export function sanitizeAnnouncementLink(url: string | null | undefined): string | null {
  const s = (url ?? "").trim();
  if (!s) return null;
  // Управляющие символы и пробелы внутри ссылки недопустимы (обход вида "java\nscript:").
  if (/[\u0000-\u0020\u007f]/.test(s)) return null;
  if (s.startsWith("/")) {
    if (s.startsWith("//") || s.startsWith("/\\")) return null;
    if (s.includes("\\")) return null;
    return s;
  }
  if (!/^https?:\/\//i.test(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (!u.hostname) return null;
    return s;
  } catch {
    return null;
  }
}

/** Внешняя ли ссылка (для target=_blank). */
export function isExternalLink(url: string): boolean {
  return /^https?:\/\//i.test(url);
}

const MSK_OFFSET_MIN = 180; // Europe/Moscow = UTC+3 без перехода на летнее время

/** datetime-local «YYYY-MM-DDTHH:MM» из формы админки трактуем как московское время. */
export function parseMoscowDateTimeLocal(s: string | null | undefined): Date | null {
  const v = (s ?? "").trim();
  if (!v) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?$/.exec(v);
  if (!m) throw new Error("Неверные дата и время: " + v);
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  const utc = Date.UTC(y, mo - 1, d, h, mi) - MSK_OFFSET_MIN * 60_000;
  const check = new Date(Date.UTC(y, mo - 1, d));
  if (check.getUTCMonth() !== mo - 1 || h > 23 || mi > 59) throw new Error("Неверные дата и время: " + v);
  return new Date(utc);
}

/** Значение для input datetime-local в московском времени. */
export function toMoscowDateTimeLocal(d: Date | string | null | undefined): string {
  if (!d) return "";
  const t = d instanceof Date ? d : new Date(d);
  if (!Number.isFinite(t.getTime())) return "";
  return new Date(t.getTime() + MSK_OFFSET_MIN * 60_000).toISOString().slice(0, 16);
}

/** Ключ закрытого баннера: при редактировании объявления updatedAt меняется и баннер показывается снова. */
export function dismissalKey(id: string, updatedAt: Date | string): string {
  const t = updatedAt instanceof Date ? updatedAt.toISOString() : String(updatedAt);
  return id + ":" + t;
}
