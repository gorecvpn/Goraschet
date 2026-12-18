import "server-only";
import { prisma } from "./db";
import { generateSchedule } from "./money";
import { addMonths, todayDate } from "./dates";
import { recalcContract } from "./contracts";
import { audit } from "./audit";
import { calcPlatformFee, canFinalizeDeal } from "./p2p";
import { normalizePassport, normalizePhone } from "./normalize";
import { assertNotBlacklisted } from "./antifraud";
import { frozenDealErrorMessage } from "./disputes";

export interface FinalizeP2pDealOptions {
  dealId: string;
  orgId: string;
  actorUserId: string | null;
  downPaymentCashboxId?: string | null;
  buyoutCashboxId?: string | null;
}

/**
 * Атомарно переводит сделку Мурабаха в реальный договор (Contract + ScheduleItem[]) в CRM выбранной компании,
 * начисляет комиссию платформы (если у компании модель SALES_PERCENT или HYBRID) и пишет AuditLog.
 */
export async function finalizeP2pDealToContract(opts: FinalizeP2pDealOptions): Promise<{ contractId: string; contractNumber: number }> {
  return prisma.$transaction(async (tx) => {
    const deal = await tx.p2pDeal.findUnique({
      where: { id: opts.dealId },
      include: {
        buyer: true,
        seller: true,
        offers: true,
      },
    });
    if (!deal) throw new Error("Сделка не найдена");
    if (deal.frozen) throw new Error(frozenDealErrorMessage(deal.frozenReason));
    if (deal.selectedOrgId !== opts.orgId || !deal.selectedOfferId) {
      throw new Error("Эта сделка закреплена за другой компанией");
    }
    if (deal.contractId) {
      const existing = await tx.contract.findUnique({ where: { id: deal.contractId }, select: { id: true, number: true } });
      if (existing) return { contractId: existing.id, contractNumber: existing.number };
    }

    const check = canFinalizeDeal({
      status: deal.status,
      chosenFulfillmentMode: deal.chosenFulfillmentMode,
      buyerSignedAt: deal.buyerSignedAt,
      companyPaidSellerAt: deal.companyPaidSellerAt,
      sellerHandoverAt: deal.sellerHandoverAt,
    });
    if (!check.ok) throw new Error(check.reason || "Нельзя завершить сделку на этом этапе");

    const offer = deal.offers.find((o) => o.id === deal.selectedOfferId && o.orgId === opts.orgId);
    if (!offer) throw new Error("Выбранное предложение не найдено");

    // Атомарная защита от двойного оформления
    const lock = await tx.p2pDeal.updateMany({
      where: { id: deal.id, status: "COMPANY_SELECTED", contractId: null, selectedOrgId: opts.orgId, frozen: false },
      data: { status: "COMPLETED", companyPaidSellerAt: deal.companyPaidSellerAt ?? new Date() },
    });
    if (lock.count !== 1) throw new Error("Сделка уже оформлена или изменила статус");

    await assertNotBlacklisted({ phone: deal.buyerPhone, passport: deal.buyerPassport }, "Оформление сделки Мурабаха недоступно");
    await assertNotBlacklisted({ phone: deal.seller.phone, passport: deal.seller.passport }, "Оформление сделки Мурабаха недоступно: продавец в чёрном списке");

    const org = await tx.organization.update({
      where: { id: opts.orgId },
      data: { nextContractNumber: { increment: 1 } },
    });
    const number = org.nextContractNumber - 1;

    // Находим или создаём клиента в CRM компании по телефону
    const normPhone = normalizePhone(deal.buyerPhone);
    let client = await tx.client.findFirst({
      where: { orgId: opts.orgId, phone: normPhone },
    });
    if (!client) {
      client = await tx.client.create({
        data: {
          orgId: opts.orgId,
          fullName: deal.buyerFullName,
          phone: normPhone,
          passport: deal.buyerPassport ? normalizePassport(deal.buyerPassport) : null,
          address: deal.buyerAddress || deal.city,
          workplace: deal.buyerWorkplace,
          guarantor: deal.buyerGuarantor,
          managerId: opts.actorUserId,
          notes: `Создан из сделки Мурабаха ${deal.code} (ID покупателя: ${deal.buyer.publicId})`,
        },
      });
    }

    const startDate = todayDate();
    // Платежи всегда ежемесячные
    const firstDueDate = addMonths(startDate, 1, startDate.getUTCDate());
    const financed = offer.total - offer.downPayment;
    const schedule = generateSchedule(financed, offer.termMonths, firstDueDate, org.roundTo);

    const contract = await tx.contract.create({
      data: {
        orgId: opts.orgId,
        number,
        clientId: client.id,
        managerId: opts.actorUserId ?? offer.createdByUserId,
        intervalDays: null,
        markupPeriod: "TERM",
        markupBase: "REMAINDER",
        productName: deal.itemName,
        productDetails: [
          deal.itemCategory ? "Категория: " + deal.itemCategory : null,
          deal.sellerSerialNumber ? "Серийный №: " + deal.sellerSerialNumber : null,
          deal.itemDescription,
          `Сделка Мурабаха ${deal.code} · Продавец ID ${deal.seller.publicId} (${deal.seller.fullName || deal.seller.phone})`,
        ]
          .filter(Boolean)
          .join("\n"),
        purchasePrice: deal.itemPrice,
        price: deal.itemPrice,
        downPayment: offer.downPayment,
        markupBp: offer.markupBp,
        markup: offer.markup,
        total: offer.total,
        termMonths: offer.termMonths,
        startDate,
        firstDueDate,
        notes: `Оформлено через Биржу Мурабаха (${deal.code})`,
        schedule: {
          create: schedule.map((s) => ({
            index: s.index,
            dueDate: s.dueDate,
            amount: s.amount,
          })),
        },
      },
    });

    if (offer.downPayment > 0) {
      const cashboxId = opts.downPaymentCashboxId || null;
      const pay = await tx.payment.create({
        data: {
          orgId: opts.orgId,
          contractId: contract.id,
          cashboxId,
          userId: opts.actorUserId,
          kind: "DOWN_PAYMENT",
          amount: offer.downPayment,
          date: startDate,
          note: "Первый взнос по сделке Мурабаха " + deal.code,
        },
      });
      if (cashboxId) {
        await tx.cashTransaction.create({
          data: {
            orgId: opts.orgId,
            cashboxId,
            type: "PAYMENT",
            amount: offer.downPayment,
            date: startDate,
            paymentId: pay.id,
            userId: opts.actorUserId,
            note: "Первый взнос №" + number + " (Мурабаха " + deal.code + ") — " + client.fullName,
          },
        });
      }
    }

    if (opts.buyoutCashboxId) {
      await tx.cashTransaction.create({
        data: {
          orgId: opts.orgId,
          cashboxId: opts.buyoutCashboxId,
          type: "PURCHASE",
          amount: -deal.itemPrice,
          date: startDate,
          userId: opts.actorUserId,
          note: "Выкуп товара у продавца по сделке Мурабаха " + deal.code + " (договор №" + number + ")",
        },
      });
    }

    await recalcContract(tx, contract.id);

    await tx.p2pDeal.update({
      where: { id: deal.id },
      data: {
        contractId: contract.id,
        buyerReceivedAt: deal.buyerReceivedAt ?? new Date(),
      },
    });

    // Начисление комиссии платформы (халяльная симсара), если компании назначен % с продаж
    const fee = calcPlatformFee({
      billingModel: org.billingModel,
      salesFeeBps: org.salesFeeBps,
      salesFeeBase: org.salesFeeBase,
      itemPrice: deal.itemPrice,
      totalWithMarkup: offer.total,
      markup: offer.markup,
    });
    if (fee.applicable) {
      await tx.platformFeeAccrual.create({
        data: {
          orgId: org.id,
          dealId: deal.id,
          contractId: contract.id,
          feeBase: fee.feeBase,
          baseAmount: fee.baseAmount,
          feeBps: fee.feeBps,
          feeAmount: fee.feeAmount,
          note: `Комиссия платформы по сделке Мурабаха ${deal.code} (договор №${number})`,
        },
      });
    }

    await audit(
      { orgId: opts.orgId, id: opts.actorUserId },
      "p2p.contract.create",
      "contract",
      contract.id,
      {
        dealId: deal.id,
        dealCode: deal.code,
        contractNumber: number,
        client: client.fullName,
        total: offer.total,
        platformFee: fee.applicable ? fee.feeAmount : 0,
      },
      tx,
    );

    return { contractId: contract.id, contractNumber: number };
  });
}
