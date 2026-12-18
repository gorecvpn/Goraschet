"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { canAccessExchange } from "@/lib/subscription";
import { assertOptionalLimit, getPlanLimits } from "@/lib/billing";
import { calcP2pOffer, canCompanyMarkPaid, canCompanyOffer } from "@/lib/p2p";
import { finalizeP2pDealToContract } from "@/lib/p2pFinalize";
import { frozenDealErrorMessage } from "@/lib/disputes";
import { getFeatureFlags } from "@/lib/featureFlags";
import { int, money, opt, percent } from "@/lib/form";
import type { P2pFulfillmentMode } from "@prisma/client";

export async function submitP2pOfferAction(dealId: string, fd: FormData) {
  return act("/exchange/" + dealId, async (u) => {
    const flags = await getFeatureFlags();
    if (!flags.exchangeEnabled) {
      throw new Error("Биржа Мурабаха временно отключена администратором");
    }
    if (!canAccessExchange(u.org)) {
      throw new Error("Доступ к бирже заявок отключён или подписка неактивна");
    }
    const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
    if (!deal) throw new Error("Заявка не найдена");
    if (deal.frozen) throw new Error(frozenDealErrorMessage(deal.frozenReason));
    if (!canCompanyOffer(deal.status)) {
      throw new Error("Заявка больше не принимает предложения");
    }

    const existingOffer = await prisma.p2pOffer.findUnique({ where: { dealId_orgId: { dealId, orgId: u.orgId } }, select: { id: true } });
    if (!existingOffer) {
      const [activeDealsCount, planLimits] = await Promise.all([
        prisma.p2pOffer.count({ where: { orgId: u.orgId, status: { in: ["PENDING", "ACCEPTED"] } } }),
        getPlanLimits(u.org.plan),
      ]);
      assertOptionalLimit(activeDealsCount, planLimits.maxDeals, "активных сделок Мурабаха");
    }

    const downPayment = money(fd, "downPayment");
    const markupBp = percent(fd, "markupPercent");
    const termMonths = int(fd, "termMonths");
    const modeRaw = opt(fd, "fulfillmentMode") ?? "BOTH";
    const fulfillmentMode: P2pFulfillmentMode =
      modeRaw === "OFFICE" || modeRaw === "REMOTE" || modeRaw === "BOTH" ? modeRaw : "BOTH";

    const calc = calcP2pOffer({
      itemPrice: deal.itemPrice,
      downPayment,
      termMonths,
      markupBp,
      roundTo: u.org.roundTo,
    });

    await prisma.p2pOffer.upsert({
      where: { dealId_orgId: { dealId, orgId: u.orgId } },
      create: {
        dealId,
        orgId: u.orgId,
        createdByUserId: u.id,
        status: "PENDING",
        itemPrice: deal.itemPrice,
        downPayment,
        markupBp,
        markup: calc.markup,
        total: calc.total,
        termMonths,
        intervalDays: null, // платежи всегда ежемесячные
        paymentAmount: calc.monthly,
        fulfillmentMode,
        officeAddress: opt(fd, "officeAddress"),
        managerContact: opt(fd, "managerContact") || u.phone || u.org.phone,
        comment: opt(fd, "comment"),
      },
      update: {
        createdByUserId: u.id,
        status: "PENDING",
        itemPrice: deal.itemPrice,
        downPayment,
        markupBp,
        markup: calc.markup,
        total: calc.total,
        termMonths,
        intervalDays: null, // платежи всегда ежемесячные
        paymentAmount: calc.monthly,
        fulfillmentMode,
        officeAddress: opt(fd, "officeAddress"),
        managerContact: opt(fd, "managerContact") || u.phone || u.org.phone,
        comment: opt(fd, "comment"),
      },
    });

    await audit(u, "p2p.offer.submit", "p2pDeal", dealId, {
      dealCode: deal.code,
      total: calc.total,
      markupBp,
      fulfillmentMode,
    });
  }, { roles: ["OWNER", "MANAGER"], ok: "Предложение отправлено покупателю" });
}

export async function withdrawP2pOfferAction(dealId: string) {
  return act("/exchange/" + dealId, async (u) => {
    const offer = await prisma.p2pOffer.findUnique({ where: { dealId_orgId: { dealId, orgId: u.orgId } } });
    if (!offer || offer.status !== "PENDING") throw new Error("Активное предложение не найдено");
    await prisma.p2pOffer.update({ where: { id: offer.id }, data: { status: "WITHDRAWN" } });
    await audit(u, "p2p.offer.withdraw", "p2pDeal", dealId, {});
  }, { roles: ["OWNER", "MANAGER"], ok: "Предложение отозвано" });
}

export async function markCompanyPaidSellerAction(dealId: string) {
  return act("/exchange/" + dealId, async (u) => {
    if (!canAccessExchange(u.org)) throw new Error("Доступ к бирже отключён");
    const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
    if (!deal || deal.selectedOrgId !== u.orgId) throw new Error("Сделка не принадлежит вашей компании");
    if (!canCompanyMarkPaid(deal)) {
      throw new Error(
        deal.chosenFulfillmentMode === "REMOTE" && !deal.buyerSignedAt
          ? "Сначала покупатель должен подписать договор своим PIN-кодом"
          : "Оплата выкупа уже отмечена или сделка на другом этапе",
      );
    }
    const updated = await prisma.p2pDeal.updateMany({
      where: { id: dealId, selectedOrgId: u.orgId, status: "COMPANY_SELECTED", companyPaidSellerAt: null, frozen: false },
      data: { companyPaidSellerAt: new Date() },
    });
    if (updated.count !== 1) throw new Error("Не удалось отметить оплату");
    await audit(u, "p2p.buyout.paid", "p2pDeal", dealId, { dealCode: deal.code, amount: deal.itemPrice });
  }, { roles: ["OWNER", "MANAGER"], ok: "Оплата выкупа продавцу отмечена" });
}

export async function finalizeP2pDealAction(dealId: string, fd: FormData) {
  return act("/exchange/" + dealId, async (u) => {
    if (!canAccessExchange(u.org)) throw new Error("Доступ к бирже отключён");
    const downPaymentCashboxId = opt(fd, "downPaymentCashboxId");
    const buyoutCashboxId = opt(fd, "buyoutCashboxId");
    const { contractId } = await finalizeP2pDealToContract({
      dealId,
      orgId: u.orgId,
      actorUserId: u.id,
      downPaymentCashboxId,
      buyoutCashboxId,
    });
    return "/contracts/" + contractId;
  }, { roles: ["OWNER", "MANAGER"], ok: "Выкуп завершён, клиент и договор рассрочки созданы в CRM!" });
}
