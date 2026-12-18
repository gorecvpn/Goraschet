import { prisma } from "./db";
import { addDays } from "./dates";
import {
  applyPromoCalculation,
  normalizePromoCode,
  validatePromoForUse,
} from "./promosPure";

export {
  PROMO_TYPES,
  PROMO_TYPE_LABEL,
  applyPromoCalculation,
  formatPromoBenefit,
  isPromoType,
  normalizePromoCode,
  validatePromoCreateInput,
  validatePromoForUse,
} from "./promosPure";

/**
 * Проверяет промокод до регистрации компании, чтобы вернуть понятную ошибку
 * раньше создания организации.
 */
export async function validatePromoCodeBeforeSignup(rawCode: string, now: Date = new Date()) {
  const code = normalizePromoCode(rawCode);
  if (!code) throw new Error("Укажите корректный промокод (латиница и цифры)");
  const promo = await prisma.promoCode.findUnique({ where: { code } });
  if (!promo) throw new Error(`Промокод «${code}» не найден`);
  const check = validatePromoForUse(promo, now);
  if (!check.ok) throw new Error(check.reason);
  return promo;
}

export interface RedeemPromoResult {
  promoId: string;
  code: string;
  type: string;
  value: number;
  partnerName: string | null;
  redemptionId: string;
  finalAmountRub: number;
  discountRub: number;
  bonusDays: number;
  extendedUntil: Date | null;
}

/**
 * Атомарно активирует промокод для компании:
 * - проверяет уникальность (promoCodeId, orgId) и лимит maxUses;
 * - инкрементирует usedCount;
 * - создаёт PromoRedemption;
 * - для BONUS_TRIAL_DAYS сразу продлевает trialEndsAt или paidUntil на value дней.
 */
export async function redeemPromoForOrg(
  rawCode: string,
  orgId: string,
  options?: { baseAmountRub?: number; now?: Date },
): Promise<RedeemPromoResult> {
  const code = normalizePromoCode(rawCode);
  if (!code) throw new Error("Введите промокод (латиница и цифры)");
  const now = options?.now ?? new Date();
  const baseAmountRub = options?.baseAmountRub ?? 0;

  return prisma.$transaction(async (tx) => {
    const promo = await tx.promoCode.findUnique({ where: { code } });
    if (!promo) throw new Error(`Промокод «${code}» не найден`);

    const check = validatePromoForUse(promo, now);
    if (!check.ok) throw new Error(check.reason);

    const existing = await tx.promoRedemption.findUnique({
      where: { promoCodeId_orgId: { promoCodeId: promo.id, orgId } },
      select: { id: true },
    });
    if (existing) {
      throw new Error(`Промокод «${promo.code}» уже активирован для этой компании`);
    }

    const updated = await tx.promoCode.updateMany({
      where: {
        id: promo.id,
        active: true,
        ...(promo.maxUses != null ? { usedCount: { lt: promo.maxUses } } : {}),
      },
      data: { usedCount: { increment: 1 } },
    });
    if (updated.count === 0) {
      throw new Error("Лимит использований промокода исчерпан");
    }

    const calc = applyPromoCalculation(promo, baseAmountRub);

    const redemption = await tx.promoRedemption.create({
      data: {
        promoCodeId: promo.id,
        orgId,
        discountRub: calc.discountRub,
        bonusDays: calc.bonusDays,
        appliedAt: now,
      },
    });

    let extendedUntil: Date | null = null;
    if (calc.bonusDays > 0) {
      const org = await tx.organization.findUnique({
        where: { id: orgId },
        select: { subscriptionStatus: true, trialEndsAt: true, paidUntil: true },
      });
      if (org) {
        if (org.subscriptionStatus === "ACTIVE" && org.paidUntil) {
          const baseDate = org.paidUntil.getTime() > now.getTime() ? org.paidUntil : now;
          extendedUntil = addDays(baseDate, calc.bonusDays);
          await tx.organization.update({
            where: { id: orgId },
            data: { paidUntil: extendedUntil },
          });
        } else {
          const baseDate = org.trialEndsAt.getTime() > now.getTime() ? org.trialEndsAt : now;
          extendedUntil = addDays(baseDate, calc.bonusDays);
          await tx.organization.update({
            where: { id: orgId },
            data: {
              trialEndsAt: extendedUntil,
              ...(org.subscriptionStatus === "EXPIRED" ? { subscriptionStatus: "TRIAL" } : {}),
            },
          });
        }
      }
    }

    return {
      promoId: promo.id,
      code: promo.code,
      type: promo.type,
      value: promo.value,
      partnerName: promo.partnerName,
      redemptionId: redemption.id,
      finalAmountRub: calc.finalAmountRub,
      discountRub: calc.discountRub,
      bonusDays: calc.bonusDays,
      extendedUntil,
    };
  });
}
