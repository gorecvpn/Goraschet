import type {
  BillingModel,
  P2pDealStatus,
  P2pFulfillmentMode,
  P2pOfferStatus,
  PlatformFeeStatus,
  SalesFeeBase,
} from "@prisma/client";
import { calcContract, type ContractCalc } from "./money";

// ─── Телефоны РФ ────────────────────────────────────────────────────────────

/** Нормализует любой российский номер (+7, 8, 7, 9...) в формат 79XXXXXXXXX. */
export function normalizeRuPhone(input: string | null | undefined): string {
  let d = (input ?? "").replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("8")) d = "7" + d.slice(1);
  if (d.length === 10 && d.startsWith("9")) d = "7" + d;
  return d;
}

export function isValidRuPhone(input: string | null | undefined): boolean {
  const d = normalizeRuPhone(input);
  return /^79\d{9}$/.test(d);
}

export function formatRuPhone(input: string | null | undefined): string {
  const d = normalizeRuPhone(input);
  if (d.length === 11 && d.startsWith("7")) {
    return "+7 (" + d.slice(1, 4) + ") " + d.slice(4, 7) + "-" + d.slice(7, 9) + "-" + d.slice(9, 11);
  }
  return input ?? "";
}

// ─── 7-значный ID и 6-значный PIN ───────────────────────────────────────────

export function isValidPin(pin: string | null | undefined): boolean {
  return typeof pin === "string" && /^\d{6}$/.test(pin);
}

export function parsePublicId(input: string | null | undefined): string | null {
  const d = (input ?? "").replace(/\D/g, "");
  return /^\d{7}$/.test(d) ? d : null;
}

export function formatPublicId(id: string | null | undefined): string {
  const d = (id ?? "").replace(/\D/g, "");
  if (d.length === 7) return d.slice(0, 3) + "-" + d.slice(3);
  return id ?? "";
}

export function generatePublicIdCandidate(): string {
  return String(1000000 + Math.floor(Math.random() * 9000000));
}

export function generateDealCode(): string {
  const num = 1000 + Math.floor(Math.random() * 9000);
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const c1 = chars[Math.floor(Math.random() * chars.length)];
  const c2 = chars[Math.floor(Math.random() * chars.length)];
  return `P2P-${num}${c1}${c2}`;
}

// ─── Расчёт предложения мурабахи (без процентов и штрафов) ──────────────────

export interface P2pOfferCalcInput {
  itemPrice: number;
  downPayment: number;
  termMonths: number;
  intervalDays?: number | null;
  markupBp?: number;
  markupOverride?: number | null;
  roundTo?: number;
}

export function calcP2pOffer(input: P2pOfferCalcInput): ContractCalc {
  return calcContract({
    price: input.itemPrice,
    downPayment: input.downPayment,
    termMonths: input.termMonths,
    intervalDays: input.intervalDays ?? null,
    markupBp: input.markupBp ?? 0,
    markupOverride: input.markupOverride ?? null,
    period: "TERM",
    base: "REMAINDER",
    roundTo: input.roundTo ?? 100,
    mode: "LAST",
  });
}

// ─── Расчёт комиссии платформы (халяльная симсара с продаж) ──────────────────

export interface PlatformFeeCalcInput {
  billingModel: BillingModel;
  salesFeeBps: number;
  salesFeeBase: SalesFeeBase;
  itemPrice: number;
  totalWithMarkup: number;
  markup: number;
}

export interface PlatformFeeCalcResult {
  applicable: boolean;
  feeBase: SalesFeeBase;
  baseAmount: number;
  feeBps: number;
  feeAmount: number;
}

export function calcPlatformFee(input: PlatformFeeCalcInput): PlatformFeeCalcResult {
  const baseAmount =
    input.salesFeeBase === "ITEM_PRICE"
      ? input.itemPrice
      : input.salesFeeBase === "MARKUP_ONLY"
        ? input.markup
        : input.totalWithMarkup;

  if (
    (input.billingModel !== "SALES_PERCENT" && input.billingModel !== "HYBRID") ||
    !Number.isInteger(input.salesFeeBps) ||
    input.salesFeeBps <= 0 ||
    baseAmount <= 0
  ) {
    return {
      applicable: false,
      feeBase: input.salesFeeBase,
      baseAmount: Math.max(0, baseAmount),
      feeBps: Math.max(0, input.salesFeeBps),
      feeAmount: 0,
    };
  }

  const feeAmount = Math.round((baseAmount * input.salesFeeBps) / 10000);
  return {
    applicable: feeAmount > 0,
    feeBase: input.salesFeeBase,
    baseAmount,
    feeBps: input.salesFeeBps,
    feeAmount,
  };
}

// ─── Гарды переходов состояний P2P-сделки ────────────────────────────────────

export function canSellerRespond(status: P2pDealStatus): boolean {
  return status === "WAITING_SELLER";
}

export function canBuyerCancel(status: P2pDealStatus): boolean {
  return status === "WAITING_SELLER" || status === "OPEN_FOR_OFFERS";
}

export function canCompanyOffer(status: P2pDealStatus): boolean {
  return status === "OPEN_FOR_OFFERS";
}

export function canBuyerSelectOffer(status: P2pDealStatus, offerStatus: P2pOfferStatus): boolean {
  return status === "OPEN_FOR_OFFERS" && offerStatus === "PENDING";
}

export function canBuyerSignRemote(deal: {
  status: P2pDealStatus;
  chosenFulfillmentMode: P2pFulfillmentMode | null;
  buyerSignedAt: Date | null;
}): boolean {
  return deal.status === "COMPANY_SELECTED" && deal.chosenFulfillmentMode === "REMOTE" && !deal.buyerSignedAt;
}

export function canCompanyMarkPaid(deal: {
  status: P2pDealStatus;
  chosenFulfillmentMode: P2pFulfillmentMode | null;
  buyerSignedAt: Date | null;
  companyPaidSellerAt: Date | null;
}): boolean {
  if (deal.status !== "COMPANY_SELECTED" || deal.companyPaidSellerAt) return false;
  if (deal.chosenFulfillmentMode === "REMOTE" && !deal.buyerSignedAt) return false;
  return true;
}

export function canSellerConfirmHandover(deal: {
  status: P2pDealStatus;
  chosenFulfillmentMode: P2pFulfillmentMode | null;
  companyPaidSellerAt: Date | null;
  sellerHandoverAt: Date | null;
}): boolean {
  return (
    deal.status === "COMPANY_SELECTED" &&
    deal.chosenFulfillmentMode === "REMOTE" &&
    Boolean(deal.companyPaidSellerAt) &&
    !deal.sellerHandoverAt
  );
}

export function canBuyerConfirmReceipt(deal: {
  status: P2pDealStatus;
  chosenFulfillmentMode: P2pFulfillmentMode | null;
  companyPaidSellerAt: Date | null;
  buyerReceivedAt: Date | null;
}): boolean {
  return (
    deal.status === "COMPANY_SELECTED" &&
    deal.chosenFulfillmentMode === "REMOTE" &&
    Boolean(deal.companyPaidSellerAt) &&
    !deal.buyerReceivedAt
  );
}

export function canFinalizeDeal(deal: {
  status: P2pDealStatus;
  chosenFulfillmentMode: P2pFulfillmentMode | null;
  buyerSignedAt: Date | null;
  companyPaidSellerAt: Date | null;
  sellerHandoverAt: Date | null;
}): { ok: boolean; reason?: string } {
  if (deal.status !== "COMPANY_SELECTED") {
    return { ok: false, reason: "Сделка должна находиться на этапе выкупа выбранной компанией" };
  }
  if (deal.chosenFulfillmentMode === "REMOTE") {
    if (!deal.buyerSignedAt) return { ok: false, reason: "Покупатель ещё не подписал договор PIN-кодом" };
    if (!deal.companyPaidSellerAt) return { ok: false, reason: "Сначала подтвердите оплату выкупа продавцу" };
    if (!deal.sellerHandoverAt) return { ok: false, reason: "Продавец ещё не подтвердил получение денег и передачу товара" };
  }
  return { ok: true };
}

// ─── Подписи статусов ───────────────────────────────────────────────────────

export const P2P_DEAL_STATUS_LABEL: Record<P2pDealStatus, string> = {
  WAITING_SELLER: "Ждёт подтверждения продавца",
  DECLINED_BY_SELLER: "Отклонена продавцом",
  OPEN_FOR_OFFERS: "На бирже (ждёт предложений)",
  COMPANY_SELECTED: "Компания выбрана · оформление",
  COMPLETED: "Договор оформлен",
  CANCELLED: "Отменена",
};

export const P2P_DEAL_STATUS_TONE: Record<P2pDealStatus, "slate" | "green" | "red" | "amber" | "blue"> = {
  WAITING_SELLER: "amber",
  DECLINED_BY_SELLER: "red",
  OPEN_FOR_OFFERS: "blue",
  COMPANY_SELECTED: "amber",
  COMPLETED: "green",
  CANCELLED: "slate",
};

export const P2P_OFFER_STATUS_LABEL: Record<P2pOfferStatus, string> = {
  PENDING: "Предложение активно",
  ACCEPTED: "Выбрано покупателем",
  CLOSED: "Закрыто",
  WITHDRAWN: "Отозвано",
};

export const P2P_FULFILLMENT_LABEL: Record<P2pFulfillmentMode, string> = {
  OFFICE: "В офисе / при встрече",
  REMOTE: "Дистанционно",
  BOTH: "В офисе или дистанционно (на выбор)",
};

export const BILLING_MODEL_LABEL: Record<BillingModel, string> = {
  SUBSCRIPTION: "Подписка (тариф)",
  SALES_PERCENT: "Процент с продаж",
  HYBRID: "Тариф + процент с продаж",
};

export const SALES_FEE_BASE_LABEL: Record<SalesFeeBase, string> = {
  ITEM_PRICE: "От цены товара",
  TOTAL_WITH_MARKUP: "От суммы с наценкой",
  MARKUP_ONLY: "От наценки (прибыли)",
};

export const PLATFORM_FEE_STATUS_LABEL: Record<PlatformFeeStatus, string> = {
  UNPAID: "К оплате",
  PAID: "Оплачена",
  WAIVED: "Списана",
};

export function intervalLabel(intervalDays: number | null | undefined): string {
  if (!intervalDays) return "в месяц";
  if (intervalDays === 7) return "в неделю";
  if (intervalDays === 14) return "раз в 2 недели";
  return `раз в ${intervalDays} дн.`;
}
