/** Верификация физлиц по паспорту: общие константы и подписи статусов (без серверных зависимостей). */

export type PassportSide = "MAIN" | "REGISTRATION";
export type VerificationStatus = "NONE" | "PENDING" | "VERIFIED" | "REJECTED";

export const PASSPORT_MAX_BYTES = 5 * 1024 * 1024;
export const PASSPORT_ALLOWED_MIME = ["image/jpeg", "image/png", "image/webp"] as const;

/** Параметр URL (main | registration) → сторона в БД. */
export function parsePassportSide(raw: string | null | undefined): PassportSide | null {
  const s = (raw ?? "").trim().toLowerCase();
  if (s === "main") return "MAIN";
  if (s === "registration") return "REGISTRATION";
  return null;
}

export function passportSideSlug(side: PassportSide): "main" | "registration" {
  return side === "MAIN" ? "main" : "registration";
}

export function normalizeVerificationStatus(raw: string | null | undefined): VerificationStatus {
  return raw === "PENDING" || raw === "VERIFIED" || raw === "REJECTED" ? raw : "NONE";
}

export const VERIFICATION_LABEL: Record<VerificationStatus, string> = {
  NONE: "Не пройдена",
  PENDING: "На проверке",
  VERIFIED: "Верифицирован ✓",
  REJECTED: "Отклонён",
};

export const VERIFICATION_TONE: Record<VerificationStatus, "slate" | "amber" | "green" | "red"> = {
  NONE: "slate",
  PENDING: "amber",
  VERIFIED: "green",
  REJECTED: "red",
};

/** Определяет реальный тип изображения по сигнатуре файла (не доверяем заголовку браузера). */
export function sniffImageMime(buf: Uint8Array): (typeof PASSPORT_ALLOWED_MIME)[number] | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 &&
    buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a
  ) return "image/png";
  if (
    buf.length >= 12 &&
    buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 &&
    buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50
  ) return "image/webp";
  return null;
}

/** Готовые причины отклонения верификации паспорта (очередь «На проверке»). */
export const VERIFICATION_REJECT_PRESETS = [
  "Размытое фото / не читается текст",
  "Не видна страница с пропиской",
  "ФИО не совпадает с паспортом",
  "Истёкший или повреждённый документ",
] as const;
