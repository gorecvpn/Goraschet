export const MAX_PHOTO_BYTES = 500 * 1024; // 500 КБ после клиентского сжатия
export const MAX_PHOTOS_PER_ENTITY = 12;

export const ALLOWED_PHOTO_MIMES = new Set(["image/jpeg", "image/webp", "image/png"]);

export const CLIENT_PHOTO_CATEGORIES = [
  { id: "PASSPORT_MAIN", label: "Паспорт (разворот)" },
  { id: "PASSPORT_REG", label: "Прописка" },
  { id: "SELFIE", label: "Селфи с паспортом" },
  { id: "OTHER", label: "Другой документ" },
] as const;

export const CONTRACT_PHOTO_CATEGORIES = [
  { id: "PRODUCT", label: "Фото товара" },
  { id: "CONTRACT", label: "Подписанный договор" },
  { id: "RECEIPT", label: "Чек / квитанция" },
  { id: "OTHER", label: "Другое" },
] as const;

export interface PhotoMeta {
  id: string;
  category: string;
  label: string | null;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  url: string;
}

export function categoryLabel(kind: "client" | "contract", category: string): string {
  const list = kind === "client" ? CLIENT_PHOTO_CATEGORIES : CONTRACT_PHOTO_CATEGORIES;
  return list.find((c) => c.id === category)?.label ?? "Документ";
}

export function isValidCategory(kind: "client" | "contract", category: string): boolean {
  const list = kind === "client" ? CLIENT_PHOTO_CATEGORIES : CONTRACT_PHOTO_CATEGORIES;
  return list.some((c) => c.id === category);
}

/** MIME по реальной сигнатуре файла (magic bytes) или null. */
export function detectImageMime(b: Uint8Array): string | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (b.length >= 8 && png.every((v, i) => b[i] === v)) return "image/png";
  const s = (from: number, to: number) => String.fromCharCode(...b.slice(from, to));
  if (b.length >= 12 && s(0, 4) === "RIFF" && s(8, 12) === "WEBP") return "image/webp";
  return null;
}

export function decodeBase64Image(dataUrl: string): { mimeType: string; buffer: Buffer } {
  const trimmed = dataUrl.trim();
  const m = /^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!m) {
    throw new Error("Поддерживаются только изображения JPEG, WebP или PNG");
  }
  if (!ALLOWED_PHOTO_MIMES.has(m[1])) {
    throw new Error("Неподдерживаемый формат изображения");
  }
  const buffer = Buffer.from(m[2], "base64");
  if (buffer.length === 0) {
    throw new Error("Пустой файл изображения");
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw new Error("Размер фото после сжатия превышает 500 КБ");
  }
  const mimeType = detectImageMime(buffer);
  if (!mimeType || mimeType !== m[1]) {
    throw new Error("Файл не является изображением JPEG, WebP или PNG");
  }
  return { mimeType, buffer };
}
