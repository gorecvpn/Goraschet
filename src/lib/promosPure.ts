export type PromoType = "DISCOUNT_PERCENT" | "DISCOUNT_RUB" | "BONUS_TRIAL_DAYS";

export const PROMO_TYPES: readonly PromoType[] = [
  "DISCOUNT_PERCENT",
  "DISCOUNT_RUB",
  "BONUS_TRIAL_DAYS",
] as const;

export const PROMO_TYPE_LABEL: Record<PromoType, string> = {
  DISCOUNT_PERCENT: "Скидка %",
  DISCOUNT_RUB: "Скидка ₽",
  BONUS_TRIAL_DAYS: "Бонусные дни триала",
};

export function isPromoType(raw: string | null | undefined): raw is PromoType {
  return typeof raw === "string" && (PROMO_TYPES as readonly string[]).includes(raw);
}

/**
 * Приводит промокод к каноническому виду:
 * обрезает пробелы, переводит в верхний регистр и удаляет недопустимые символы (остаются A-Z, 0-9, -, _).
 */
export function normalizePromoCode(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, "")
    .slice(0, 32);
}

export interface PromoLike {
  code?: string;
  type: string;
  value: number;
  active: boolean;
  maxUses: number | null;
  usedCount: number;
  expiresAt: Date | string | null;
}

export type PromoValidationResult =
  | { ok: true }
  | { ok: false; reason: string };

export function validatePromoForUse(
  promo: PromoLike,
  now: Date = new Date(),
): PromoValidationResult {
  if (!promo.active) {
    return { ok: false, reason: "Промокод отключён администратором" };
  }
  if (promo.expiresAt != null) {
    const exp = promo.expiresAt instanceof Date ? promo.expiresAt : new Date(promo.expiresAt);
    if (!Number.isNaN(exp.getTime()) && exp.getTime() <= now.getTime()) {
      return { ok: false, reason: "Срок действия промокода истёк" };
    }
  }
  if (promo.maxUses != null && promo.usedCount >= promo.maxUses) {
    return { ok: false, reason: "Лимит использований промокода исчерпан" };
  }
  return { ok: true };
}

export interface PromoCalculationResult {
  finalAmountRub: number;
  discountRub: number;
  bonusDays: number;
}

/**
 * Рассчитывает итог применения промокода к сумме счёта (в рублях).
 * Итоговая сумма всегда >= 0 ₽ (никогда не отрицательная).
 */
export function applyPromoCalculation(
  promo: Pick<PromoLike, "type" | "value">,
  baseAmountRub: number,
): PromoCalculationResult {
  const safeBase = Number.isFinite(baseAmountRub) ? Math.max(0, Math.round(baseAmountRub)) : 0;
  const rawVal = Number.isFinite(promo.value) ? Math.max(0, Math.round(promo.value)) : 0;

  if (promo.type === "DISCOUNT_PERCENT") {
    const pct = Math.min(100, rawVal);
    const discountRub = Math.min(safeBase, Math.round((safeBase * pct) / 100));
    return {
      finalAmountRub: Math.max(0, safeBase - discountRub),
      discountRub,
      bonusDays: 0,
    };
  }

  if (promo.type === "DISCOUNT_RUB") {
    const discountRub = Math.min(safeBase, rawVal);
    return {
      finalAmountRub: Math.max(0, safeBase - discountRub),
      discountRub,
      bonusDays: 0,
    };
  }

  if (promo.type === "BONUS_TRIAL_DAYS") {
    return {
      finalAmountRub: safeBase,
      discountRub: 0,
      bonusDays: rawVal,
    };
  }

  return {
    finalAmountRub: safeBase,
    discountRub: 0,
    bonusDays: 0,
  };
}

export function formatPromoBenefit(promo: Pick<PromoLike, "type" | "value">): string {
  if (promo.type === "DISCOUNT_PERCENT") return `−${promo.value}%`;
  if (promo.type === "DISCOUNT_RUB") return `−${promo.value.toLocaleString("ru-RU")} ₽`;
  if (promo.type === "BONUS_TRIAL_DAYS") return `+${promo.value} дн. триала`;
  return String(promo.value);
}

export function validatePromoCreateInput(input: {
  code: string;
  type: string;
  value: number;
  maxUses?: number | null;
}): { ok: true; code: string; type: PromoType; value: number; maxUses: number | null } | { ok: false; error: string } {
  const code = normalizePromoCode(input.code);
  if (code.length < 3 || code.length > 32) {
    return { ok: false, error: "Код промокода — от 3 до 32 символов (латиница, цифры, - и _)" };
  }
  if (!isPromoType(input.type)) {
    return { ok: false, error: "Неверный тип промокода" };
  }
  if (!Number.isInteger(input.value) || input.value <= 0) {
    return { ok: false, error: "Значение промокода должно быть целым числом больше 0" };
  }
  if (input.type === "DISCOUNT_PERCENT" && input.value > 100) {
    return { ok: false, error: "Скидка в процентах не может превышать 100%" };
  }
  if (input.type === "DISCOUNT_RUB" && input.value > 1_000_000) {
    return { ok: false, error: "Скидка в рублях не может превышать 1 000 000 ₽" };
  }
  if (input.type === "BONUS_TRIAL_DAYS" && input.value > 365) {
    return { ok: false, error: "Бонусный период не может превышать 365 дней" };
  }
  let maxUses: number | null = null;
  if (input.maxUses != null) {
    if (!Number.isInteger(input.maxUses) || input.maxUses < 1) {
      return { ok: false, error: "Лимит использований должен быть не меньше 1 (или оставьте пустым для безлимита)" };
    }
    maxUses = input.maxUses;
  }
  return { ok: true, code, type: input.type, value: input.value, maxUses };
}
