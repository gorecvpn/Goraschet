import { describe, expect, it } from "vitest";
import {
  applyPromoCalculation,
  formatPromoBenefit,
  normalizePromoCode,
  validatePromoCreateInput,
  validatePromoForUse,
} from "../src/lib/promosPure";

describe("promosPure — промокоды и партнёрские коды", () => {
  it("normalizePromoCode обрезает пробелы, переводит в верхний регистр и убирает лишние символы", () => {
    expect(normalizePromoCode("  grozny30  ")).toBe("GROZNY30");
    expect(normalizePromoCode("partner-10_vip!")).toBe("PARTNER-10_VIP");
    expect(normalizePromoCode("  test код 2026 ")).toBe("TEST2026");
    expect(normalizePromoCode(null)).toBe("");
  });

  it("validatePromoForUse проверяет активность, срок действия и лимит использований", () => {
    const now = new Date("2026-12-18T12:00:00Z");
    const base = {
      type: "DISCOUNT_PERCENT",
      value: 15,
      active: true,
      maxUses: 10,
      usedCount: 3,
      expiresAt: new Date("2026-12-31T23:59:59Z"),
    };

    expect(validatePromoForUse(base, now)).toEqual({ ok: true });
    expect(validatePromoForUse({ ...base, active: false }, now).ok).toBe(false);
    expect(
      validatePromoForUse({ ...base, expiresAt: new Date("2026-12-18T11:59:59Z") }, now).ok,
    ).toBe(false);
    expect(validatePromoForUse({ ...base, usedCount: 10 }, now).ok).toBe(false);
    expect(validatePromoForUse({ ...base, maxUses: null, usedCount: 999 }, now)).toEqual({ ok: true });
  });

  it("applyPromoCalculation корректно считает процентную скидку, фиксированную скидку и бонусные дни", () => {
    expect(applyPromoCalculation({ type: "DISCOUNT_PERCENT", value: 15 }, 4000)).toEqual({
      finalAmountRub: 3400,
      discountRub: 600,
      bonusDays: 0,
    });

    expect(applyPromoCalculation({ type: "DISCOUNT_PERCENT", value: 150 }, 2000)).toEqual({
      finalAmountRub: 0,
      discountRub: 2000,
      bonusDays: 0,
    });

    expect(applyPromoCalculation({ type: "DISCOUNT_RUB", value: 1000 }, 3500)).toEqual({
      finalAmountRub: 2500,
      discountRub: 1000,
      bonusDays: 0,
    });

    // Итоговая сумма никогда не уходит в минус
    expect(applyPromoCalculation({ type: "DISCOUNT_RUB", value: 5000 }, 1200)).toEqual({
      finalAmountRub: 0,
      discountRub: 1200,
      bonusDays: 0,
    });

    expect(applyPromoCalculation({ type: "BONUS_TRIAL_DAYS", value: 14 }, 2900)).toEqual({
      finalAmountRub: 2900,
      discountRub: 0,
      bonusDays: 14,
    });
  });

  it("formatPromoBenefit форматирует выгоду по-русски", () => {
    expect(formatPromoBenefit({ type: "DISCOUNT_PERCENT", value: 20 })).toBe("−20%");
    expect(formatPromoBenefit({ type: "DISCOUNT_RUB", value: 1500 })).toMatch(/−1.*500 ₽/);
    expect(formatPromoBenefit({ type: "BONUS_TRIAL_DAYS", value: 14 })).toBe("+14 дн. триала");
  });

  it("validatePromoCreateInput отсекает некорректные коды и значения", () => {
    expect(validatePromoCreateInput({ code: "AB", type: "DISCOUNT_PERCENT", value: 10 }).ok).toBe(false);
    expect(validatePromoCreateInput({ code: "VALID10", type: "DISCOUNT_PERCENT", value: 101 }).ok).toBe(false);
    expect(validatePromoCreateInput({ code: "VALID10", type: "BONUS_TRIAL_DAYS", value: 400 }).ok).toBe(false);
    expect(validatePromoCreateInput({ code: "VALID10", type: "DISCOUNT_RUB", value: 500, maxUses: 0 }).ok).toBe(false);

    const okRes = validatePromoCreateInput({ code: "grozny30", type: "BONUS_TRIAL_DAYS", value: 30, maxUses: 50 });
    expect(okRes).toEqual({
      ok: true,
      code: "GROZNY30",
      type: "BONUS_TRIAL_DAYS",
      value: 30,
      maxUses: 50,
    });
  });
});
