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

export function decodeBase64Image(dataUrl: string): { mimeType: string; buffer: Buffer } {
  const trimmed = dataUrl.trim();
  const m = /^data:(image\/(?:jpeg|webp|png));base64,([A-Za-z0-9+/=]+)$/.exec(trimmed);
  if (!m) {
    throw new Error("Поддерживаются только изображения JPEG, WebP или PNG");
  }
  const mimeType = m[1];
  if (!ALLOWED_PHOTO_MIMES.has(mimeType)) {
    throw new Error("Неподдерживаемый формат изображения");
  }
  const buffer = Buffer.from(m[2], "base64");
  if (buffer.length === 0) {
    throw new Error("Пустой файл изображения");
  }
  if (buffer.length > MAX_PHOTO_BYTES) {
    throw new Error("Размер фото после сжатия превышает 500 КБ");
  }
  return { mimeType, buffer };
}
