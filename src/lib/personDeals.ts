/** Разделение сделок физлица в кабинете /me на активные и завершённые. */

type ContractLike = {
  status: string;
  total: number;
  downPayment: number;
  schedule: { paidAmount: number }[];
} | null;

export type BuyerDealLike = { status: string; contract: ContractLike };
export type SellerDealLike = { status: string };

/** Сколько всего оплачено по договору (взнос + платежи по графику), копейки. */
export function contractPaidCents(c: NonNullable<ContractLike>): number {
  return c.schedule.reduce((s, it) => s + it.paidAmount, 0) + c.downPayment;
}

/** Договор погашен: закрыт или оплачен полностью. */
export function isContractPaidOff(c: ContractLike): boolean {
  if (!c) return false;
  if (c.status === "CLOSED") return true;
  return c.total > 0 && contractPaidCents(c) >= c.total;
}

/**
 * Покупка завершена: сделка отменена, договор отменён либо договор погашен.
 * Сделка COMPLETED («Договор оформлен») с ещё не погашенным договором остаётся в «Мои покупки».
 */
export function isBuyerDealFinished(d: BuyerDealLike): boolean {
  if (d.status === "CANCELLED") return true;
  if (d.contract?.status === "CANCELLED") return true;
  return isContractPaidOff(d.contract);
}

/** Продажа завершена: сделка оформлена (продавец получил выкуп) или отменена. */
export function isSellerDealFinished(d: SellerDealLike): boolean {
  return d.status === "COMPLETED" || d.status === "CANCELLED";
}
