import { parseRub } from "./money";

/**
 * Извлекает до 10 локальных цифр российского номера (без кода страны 7/8).
 */
export function extractRuPhoneDigits10(input: string | null | undefined): string {
  let d = (input ?? "").replace(/\D/g, "");
  if (d.length >= 11 && (d.startsWith("7") || d.startsWith("8"))) {
    d = d.slice(1);
  }
  return d.slice(0, 10);
}

/**
 * Форматирует локальные 10 цифр в маску "(999) 123-45-67".
 */
export function formatPhoneMaskRu(input: string | null | undefined): string {
  const d = extractRuPhoneDigits10(input);
  if (!d) return "";
  if (d.length <= 3) return "(" + d;
  if (d.length <= 6) return "(" + d.slice(0, 3) + ") " + d.slice(3);
  if (d.length <= 8) return "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6);
  return "(" + d.slice(0, 3) + ") " + d.slice(3, 6) + "-" + d.slice(6, 8) + "-" + d.slice(8, 10);
}

/**
 * Собирает полный российский телефон "+7 (999) 123-45-67" (или "" если цифр нет).
 */
export function toFullRuPhone(input: string | null | undefined): string {
  const d = extractRuPhoneDigits10(input);
  if (!d) return "";
  return "+7 " + formatPhoneMaskRu(d);
}

/**
 * Форматирует серию паспорта РФ (4 цифры) -> "XX XX".
 */
export function formatPassportSeries(input: string | null | undefined): string {
  const d = (input ?? "").replace(/\D/g, "").slice(0, 4);
  if (d.length <= 2) return d;
  return d.slice(0, 2) + " " + d.slice(2);
}

/**
 * Форматирует номер паспорта РФ (6 цифр) -> "XXXXXX".
 */
export function formatPassportNumber(input: string | null | undefined): string {
  return (input ?? "").replace(/\D/g, "").slice(0, 6);
}

/**
 * Делит сохранённую строку паспорта на серию ("XX XX") и номер ("XXXXXX").
 */
export function splitPassportSeriesNumber(passport: string | null | undefined): {
  series: string;
  number: string;
} {
  const d = (passport ?? "").replace(/\D/g, "");
  if (!d) return { series: "", number: "" };
  return {
    series: formatPassportSeries(d.slice(0, 4)),
    number: formatPassportNumber(d.slice(4, 10)),
  };
}

/**
 * Объединяет серию и номер в единую строку "XXXX XXXXXX" для обратной совместимости с БД и PDF.
 */
export function joinPassportSeriesNumber(series: string, number: string): string {
  const s = series.replace(/\D/g, "").slice(0, 4);
  const n = number.replace(/\D/g, "").slice(0, 6);
  if (!s && !n) return "";
  if (s && n) return s + " " + n;
  return s || n;
}

export interface StructuredAddressParts {
  region: string;
  street: string;
  house: string;
  flat: string;
}

/**
 * Собирает адрес из структурированных полей.
 */
export function composeStructuredAddress(parts: Partial<StructuredAddressParts>): string {
  const tokens: string[] = [];
  const region = (parts.region ?? "").trim();
  const street = (parts.street ?? "").trim();
  const house = (parts.house ?? "").trim();
  const flat = (parts.flat ?? "").trim();
  if (region) tokens.push(region);
  if (street) tokens.push(street);
  if (house) tokens.push(/^(д\.|дом\s)/i.test(house) ? house : "д. " + house);
  if (flat) tokens.push(/^(кв\.|квартира\s)/i.test(flat) ? flat : "кв. " + flat);
  return tokens.join(", ");
}

/**
 * Форматирует целое число с пробелами-разделителями тысяч ("50 000").
 */
export function formatSpacedInt(input: string | number | null | undefined): string {
  const raw = typeof input === "number" ? String(Math.round(input)) : (input ?? "");
  const d = raw.replace(/\D/g, "");
  if (!d) return "";
  return d.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
}

export interface ContractItemRow {
  id: string;
  name: string;
  quantity: number;
  /** Цена за единицу в рублях (строка ввода) */
  price: string;
  /** Закупочная цена за единицу в рублях (строка ввода, опционально) */
  purchasePrice?: string;
}

export interface ContractItemsSummary {
  totalPriceK: number;
  totalPurchaseK: number;
  combinedProductName: string;
  hasItemName: boolean;
  serializedItems: { name: string; quantity: number; price: number }[];
}

function safeParseRub(s: string | undefined): number {
  if (!s) return 0;
  try {
    return Math.max(0, parseRub(s));
  } catch {
    return 0;
  }
}

/**
 * Считает итог по позициям договора: общую цену, закупочную цену,
 * объединённое название товара и сериализуемый JSON-массив items.
 */
export function computeContractItemsSummary(items: ContractItemRow[]): ContractItemsSummary {
  let totalPriceK = 0;
  let totalPurchaseK = 0;
  const names: string[] = [];
  const serializedItems: { name: string; quantity: number; price: number }[] = [];

  for (const row of items) {
    const qty = Number.isFinite(row.quantity) && row.quantity >= 1 ? Math.floor(row.quantity) : 1;
    const unitPriceK = safeParseRub(row.price);
    const unitPurchaseK = safeParseRub(row.purchasePrice);
    totalPriceK += unitPriceK * qty;
    totalPurchaseK += unitPurchaseK * qty;
    const trimmed = row.name.trim();
    if (trimmed) {
      names.push(qty > 1 ? `${trimmed} ×${qty}` : trimmed);
      serializedItems.push({ name: trimmed, quantity: qty, price: unitPriceK });
    } else if (unitPriceK > 0) {
      serializedItems.push({ name: "Товар", quantity: qty, price: unitPriceK });
    }
  }

  return {
    totalPriceK,
    totalPurchaseK,
    combinedProductName: names.join(", "),
    hasItemName: names.length > 0,
    serializedItems,
  };
}

/**
 * Список незаполненных обязательных полей договора для живой подсказки «Осталось: …».
 */
export function computeContractMissingFields(input: {
  clientId: string;
  hasItemName: boolean;
  totalPriceK: number;
  termMonths: number;
}): string[] {
  const missing: string[] = [];
  if (!input.clientId.trim()) missing.push("клиент");
  if (!input.hasItemName) missing.push("название товара");
  if (input.totalPriceK <= 0) missing.push("цена товара");
  if (!Number.isFinite(input.termMonths) || input.termMonths < 1) missing.push("срок");
  return missing;
}

/**
 * Считает первоначальный взнос в копейках от цены товара по проценту (0..100).
 */
export function computeDownPaymentFromPercent(priceK: number, percent: number): number {
  if (priceK <= 0 || !Number.isFinite(percent) || percent <= 0) return 0;
  const clamped = Math.min(100, Math.max(0, percent));
  // Округляем до целых рублей (100 копеек) для аккуратного отображения
  return Math.round((priceK * clamped) / 100 / 100) * 100;
}

/**
 * При включённом режиме «Итоговая цена вручную» возвращает наценку в копейках (total - price).
 */
export function computeManualTotalMarkupOverride(input: {
  manualTotalK: number;
  priceK: number;
}): number | null {
  if (input.priceK <= 0 || input.manualTotalK < input.priceK) return null;
  return input.manualTotalK - input.priceK;
}

/**
 * Проверяет, есть ли в форме несохранённые изменения.
 */
export function isFormDirty(initialSnapshot: string, currentSnapshot: string): boolean {
  return initialSnapshot !== currentSnapshot;
}
