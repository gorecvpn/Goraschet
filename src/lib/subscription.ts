import type { BillingModel, Organization, SubscriptionStatus } from "@prisma/client";

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  TRIAL: "Пробный период",
  ACTIVE: "Подписка активна",
  EXPIRED: "Подписка закончилась",
  BLOCKED: "Заблокировано",
};

type SubOrg = Pick<Organization, "subscriptionStatus" | "trialEndsAt" | "paidUntil"> & {
  billingModel?: BillingModel;
  exchangeEnabled?: boolean;
};

/** Фактический статус с учётом дат и модели биллинга: пробный период и оплаченный срок истекают сами. */
export function effectiveStatus(org: SubOrg, now = new Date()): SubscriptionStatus {
  if (org.subscriptionStatus === "BLOCKED") return "BLOCKED";
  if (org.subscriptionStatus === "ACTIVE") {
    if (org.billingModel === "SALES_PERCENT") return "ACTIVE";
    if (org.paidUntil && org.paidUntil < now) return "EXPIRED";
    return "ACTIVE";
  }
  if (org.subscriptionStatus === "TRIAL") {
    if (org.billingModel === "SALES_PERCENT") return "TRIAL";
    return org.trialEndsAt < now ? "EXPIRED" : "TRIAL";
  }
  return "EXPIRED";
}

export function canWrite(org: SubOrg, now = new Date()) {
  const s = effectiveStatus(org, now);
  return s === "TRIAL" || s === "ACTIVE";
}

export function canAccessExchange(org: SubOrg, now = new Date()) {
  if (org.exchangeEnabled === false) return false;
  return canWrite(org, now);
}

export function daysLeft(org: SubOrg, now = new Date()): number | null {
  if (org.billingModel === "SALES_PERCENT") return null;
  const s = effectiveStatus(org, now);
  const end = s === "TRIAL" ? org.trialEndsAt : s === "ACTIVE" ? org.paidUntil : null;
  if (!end) return null;
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86400000));
}
