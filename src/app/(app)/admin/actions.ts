"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { requireSuperAdmin } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { str, optDate } from "@/lib/form";
import { PLANS } from "@/lib/plans";
import type { SubscriptionStatus } from "@prisma/client";

export async function updateSubscription(orgId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin", async (u) => {
    const status = str(fd, "status") as SubscriptionStatus;
    if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
    const plan = str(fd, "plan");
    if (!(plan in PLANS)) throw new Error("Неверный тариф");
    const paidUntil = optDate(fd, "paidUntil");
    const trialEndsAt = optDate(fd, "trialEndsAt");
    await prisma.organization.update({ where: { id: orgId }, data: { subscriptionStatus: status, plan, paidUntil, ...(trialEndsAt ? { trialEndsAt } : {}) } });
    await audit({ orgId, id: null }, "subscription.update", "organization", orgId, { status, plan, paidUntil: paidUntil?.toISOString() ?? null, by: u.email });
  }, { readonly: true, ok: "Подписка обновлена" });
}
