import type { Organization, SubscriptionStatus } from "@prisma/client";

export const STATUS_LABEL: Record<SubscriptionStatus, string> = {
  TRIAL: "Пробный период",
  ACTIVE: "Подписка активна",
  EXPIRED: "Подписка закончилась",
  BLOCKED: "Заблокировано",
};

/** Фактический статус с учётом дат: пробный период и оплаченный срок истекают сами. */
export function effectiveStatus(org: Pick<Organization, "subscriptionStatus" | "trialEndsAt" | "paidUntil">, now = new Date()): SubscriptionStatus {
  if (org.subscriptionStatus === "BLOCKED") return "BLOCKED";
  if (org.subscriptionStatus === "ACTIVE") {
    if (org.paidUntil && org.paidUntil < now) return "EXPIRED";
    return "ACTIVE";
  }
  if (org.subscriptionStatus === "TRIAL") return org.trialEndsAt < now ? "EXPIRED" : "TRIAL";
  return "EXPIRED";
}

export function canWrite(org: Pick<Organization, "subscriptionStatus" | "trialEndsAt" | "paidUntil">, now = new Date()) {
  const s = effectiveStatus(org, now);
  return s === "TRIAL" || s === "ACTIVE";
}

export function daysLeft(org: Pick<Organization, "subscriptionStatus" | "trialEndsAt" | "paidUntil">, now = new Date()): number | null {
  const s = effectiveStatus(org, now);
  const end = s === "TRIAL" ? org.trialEndsAt : s === "ACTIVE" ? org.paidUntil : null;
  if (!end) return null;
  return Math.max(0, Math.ceil((end.getTime() - now.getTime()) / 86400000));
}
