"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { hashPassword, requireSuperAdmin } from "@/lib/auth";
import { hashPin } from "@/lib/personAuth";
import { audit } from "@/lib/audit";
import { bool, opt, optDate, percent, str } from "@/lib/form";
import { PLANS } from "@/lib/plans";
import { isValidPin } from "@/lib/p2p";
import type { BillingModel, Role, SalesFeeBase, SubscriptionStatus } from "@prisma/client";

export async function updateSubscription(orgId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=orgs", async (u) => {
    const status = str(fd, "status") as SubscriptionStatus;
    if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
    const plan = str(fd, "plan");
    if (!(plan in PLANS)) throw new Error("Неверный тариф");
    const paidUntil = optDate(fd, "paidUntil");
    const trialEndsAt = optDate(fd, "trialEndsAt");
    const billingModel = (opt(fd, "billingModel") ?? "SUBSCRIPTION") as BillingModel;
    if (!["SUBSCRIPTION", "SALES_PERCENT", "HYBRID"].includes(billingModel)) throw new Error("Неверная модель биллинга");
    const salesFeeBps = percent(fd, "salesFeePercent");
    if (salesFeeBps < 0 || salesFeeBps > 5000) throw new Error("Комиссия с продаж — от 0 до 50%");
    const salesFeeBase = (opt(fd, "salesFeeBase") ?? "TOTAL_WITH_MARKUP") as SalesFeeBase;
    if (!["ITEM_PRICE", "TOTAL_WITH_MARKUP", "MARKUP_ONLY"].includes(salesFeeBase)) throw new Error("Неверная база комиссии");
    const exchangeEnabled = bool(fd, "exchangeEnabled");
    const exchangeVerified = bool(fd, "exchangeVerified");

    await prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionStatus: status,
        plan,
        paidUntil,
        ...(trialEndsAt ? { trialEndsAt } : {}),
        billingModel,
        salesFeeBps,
        salesFeeBase,
        exchangeEnabled,
        exchangeVerified,
      },
    });
    await audit({ orgId, id: null }, "admin.org.update", "organization", orgId, {
      status,
      plan,
      billingModel,
      salesFeeBps,
      salesFeeBase,
      exchangeEnabled,
      exchangeVerified,
      by: u.email,
    });
  }, { readonly: true, ok: "Настройки компании обновлены" });
}

export async function toggleOrgStatus(orgId: string, nextStatus: "ACTIVE" | "BLOCKED") {
  await requireSuperAdmin();
  return act("/admin?tab=orgs", async (u) => {
    await prisma.organization.update({
      where: { id: orgId },
      data: { subscriptionStatus: nextStatus },
    });
    await audit({ orgId, id: null }, "admin.org.status", "organization", orgId, { nextStatus, by: u.email });
  }, { readonly: true, ok: nextStatus === "BLOCKED" ? "Компания заблокирована" : "Компания активирована" });
}

export async function adminUpdateStaffUser(userId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=orgs", async (u) => {
    const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const role = (opt(fd, "role") ?? target.role) as Role;
    const active = bool(fd, "active");
    const newPassword = opt(fd, "newPassword");
    const data: { role: Role; active: boolean; passwordHash?: string } = { role, active };
    if (newPassword) {
      if (newPassword.length < 6) throw new Error("Пароль — минимум 6 символов");
      data.passwordHash = await hashPassword(newPassword);
    }
    await prisma.user.update({ where: { id: userId }, data });
    if (!active) await prisma.session.deleteMany({ where: { userId } });
    await audit({ orgId: target.orgId, id: null }, "admin.staff.update", "user", userId, {
      role,
      active,
      passwordReset: Boolean(newPassword),
      by: u.email,
    });
  }, { readonly: true, ok: "Данные сотрудника обновлены" });
}

export async function adminBlockPerson(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    const reason = opt(fd, "blockReason") || "Заблокирован администратором платформы";
    await prisma.$transaction([
      prisma.personAccount.update({
        where: { id: personId },
        data: { blockedAt: new Date(), blockReason: reason },
      }),
      prisma.personSession.deleteMany({ where: { personId } }),
    ]);
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.block", "personAccount", personId, { reason, by: u.email });
  }, { readonly: true, ok: "Пользователь заблокирован, сессии завершены" });
}

export async function adminUnblockPerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: { blockedAt: null, blockReason: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.unblock", "personAccount", personId, { by: u.email });
  }, { readonly: true, ok: "Пользователь разблокирован" });
}

export async function adminUnlockPersonPin(personId: string) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: { pinFailedAttempts: 0, pinLockedUntil: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.unlock_pin", "personAccount", personId, { by: u.email });
  }, { readonly: true, ok: "Блокировка PIN снята" });
}

export async function adminResetPersonPin(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    const tempPin = opt(fd, "tempPin");
    if (tempPin) {
      if (!isValidPin(tempPin)) throw new Error("Временный PIN должен состоять ровно из 6 цифр");
      const pinHash = await hashPin(tempPin);
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: { pinHash, pinFailedAttempts: 0, pinLockedUntil: null, mustResetPin: false },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await audit({ orgId: u.orgId, id: u.id }, "admin.person.set_pin", "personAccount", personId, { by: u.email });
    } else {
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: { mustResetPin: true, pinFailedAttempts: 0, pinLockedUntil: null },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await audit({ orgId: u.orgId, id: u.id }, "admin.person.force_reset_pin", "personAccount", personId, { by: u.email });
    }
  }, { readonly: true, ok: "PIN-код сброшен" });
}

export async function adminEditPerson(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: {
        fullName: opt(fd, "fullName"),
        city: opt(fd, "city"),
        adminNote: opt(fd, "adminNote"),
      },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.edit", "personAccount", personId, { by: u.email });
  }, { readonly: true, ok: "Профиль физлица обновлён" });
}

export async function adminVerifyPerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    const sides = await prisma.personPassportPhoto.findMany({ where: { personId }, select: { side: true } });
    const has = new Set(sides.map((s) => s.side));
    if (!has.has("MAIN") || !has.has("REGISTRATION")) {
      throw new Error("Для верификации нужны оба фото паспорта: главная страница и прописка");
    }
    await prisma.personAccount.update({
      where: { id: personId },
      data: { verificationStatus: "VERIFIED", verifiedAt: new Date(), verificationNote: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.verify", "personAccount", personId, { by: u.email });
  }, { readonly: true, ok: "Физлицо верифицировано" });
}

export async function adminRejectPersonVerification(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    const note = opt(fd, "verificationNote")?.slice(0, 300) ?? null;
    await prisma.personAccount.update({
      where: { id: personId },
      data: { verificationStatus: "REJECTED", verifiedAt: null, verificationNote: note },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.reject_verification", "personAccount", personId, { reason: note, by: u.email });
  }, { readonly: true, ok: "Верификация отклонена" });
}

export async function adminDeletePerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin?tab=people", async (u) => {
    const dealCount = await prisma.p2pDeal.count({
      where: { OR: [{ buyerId: personId }, { sellerId: personId }] },
    });
    if (dealCount > 0) {
      throw new Error("Нельзя удалить пользователя со сделками (" + dealCount + "). Используйте блокировку.");
    }
    await prisma.personAccount.delete({ where: { id: personId } });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.delete", "personAccount", personId, { by: u.email });
  }, { readonly: true, ok: "Пользователь удалён" });
}

export async function adminCancelP2pDeal(dealId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin?tab=deals", async (u) => {
    const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
    if (!deal) throw new Error("Сделка не найдена");
    if (deal.status === "COMPLETED") throw new Error("Завершённую сделку с созданным договором нельзя отменить из админки");
    const reason = opt(fd, "reason") || "Отменено администратором платформы";
    await prisma.$transaction([
      prisma.p2pDeal.update({
        where: { id: dealId },
        data: { status: "CANCELLED", cancelledBy: "ADMIN", cancelReason: reason },
      }),
      prisma.p2pOffer.updateMany({
        where: { dealId, status: { in: ["PENDING", "ACCEPTED"] } },
        data: { status: "CLOSED" },
      }),
    ]);
    await audit({ orgId: u.orgId, id: u.id }, "admin.p2p.cancel", "p2pDeal", dealId, { code: deal.code, reason, by: u.email });
  }, { readonly: true, ok: "Сделка отменена" });
}

export async function adminUpdateFeeStatus(feeId: string, nextStatus: "PAID" | "WAIVED") {
  await requireSuperAdmin();
  return act("/admin?tab=fees", async (u) => {
    const fee = await prisma.platformFeeAccrual.update({
      where: { id: feeId },
      data: { status: nextStatus, paidAt: nextStatus === "PAID" ? new Date() : null },
    });
    await audit({ orgId: fee.orgId, id: null }, "admin.fee." + nextStatus.toLowerCase(), "platformFeeAccrual", feeId, {
      feeAmount: fee.feeAmount,
      by: u.email,
    });
  }, { readonly: true, ok: nextStatus === "PAID" ? "Комиссия отмечена оплаченной" : "Комиссия списана" });
}
