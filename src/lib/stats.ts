import type { Contract, ScheduleItem, Payment, Investor, CashTransaction, ContractFunding } from "@prisma/client";
import { investorParts, summarizeInvestor, PPM } from "./investors";
import { overdueInfo, realizedProfit, shareOf, formatRub } from "./money";
import { addMonths, startOfMonth, endOfMonth } from "./dates";

export type FullContract = Contract & { schedule: ScheduleItem[]; payments: Payment[]; investor?: Investor | null; fundings?: ContractFunding[] };

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const MONTHS_RU = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const monthLabel = (key: string) => MONTHS_RU[parseInt(key.slice(5, 7), 10) - 1] + " " + key.slice(2, 4);

export function collected(c: FullContract) {
  return c.payments.reduce((s, p) => s + p.amount, 0);
}

export function contractState(c: FullContract, today: Date) {
  if (c.status !== "ACTIVE") {
    return {
      overdueAmount: 0,
      overdueDays: 0,
      overdueCount: 0,
      oldestDue: null,
      remaining: 0,
      nextDue: null,
      collected: collected(c),
    };
  }
  const info = overdueInfo(c.schedule, today);
  return { ...info, collected: collected(c) };
}

export interface ProfitPart { margin: number; investorShare: number; collected: number }

/** Маржа из оплат по договорам за период (включительно). */
export function profitFromPayments(contracts: FullContract[], from: Date, to: Date): ProfitPart {
  let margin = 0, investorShare = 0, coll = 0;
  for (const c of contracts) {
    if (c.status === "CANCELLED") continue;
    for (const p of c.payments) {
      if (p.date < from || p.date > to) continue;
      const m = realizedProfit(c, p.amount);
      margin += m;
      coll += p.amount;
      for (const part of investorParts(c, (id) => (c.investor && c.investor.id === id ? c.investor.profitShareBp : undefined))) investorShare += shareOf(Math.round((m * part.sharePpm) / PPM), part.profitShareBp);
    }
  }
  return { margin, investorShare, collected: coll };
}

export function expensesIn(txs: Pick<CashTransaction, "type" | "amount" | "date">[], from: Date, to: Date) {
  return txs.filter((t) => t.type === "EXPENSE" && t.date >= from && t.date <= to).reduce((s, t) => s - t.amount, 0);
}

export function monthlySeries(contracts: FullContract[], txs: Pick<CashTransaction, "type" | "amount" | "date">[], today: Date, months = 12) {
  const out: { key: string; collected: number; margin: number; net: number; issued: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const from = startOfMonth(addMonths(startOfMonth(today), -i));
    const to = endOfMonth(from);
    const p = profitFromPayments(contracts, from, to);
    const exp = expensesIn(txs, from, to);
    const issued = contracts.filter((c) => c.status !== "CANCELLED" && c.startDate >= from && c.startDate <= to).reduce((s, c) => s + c.total, 0);
    out.push({ key: monthKey(from), collected: p.collected, margin: p.margin, net: p.margin - p.investorShare - exp, issued });
  }
  return out;
}

export function forecast(contracts: Pick<FullContract, "status" | "schedule">[], today: Date, months = 6) {
  const out: { key: string; expected: number }[] = [];
  for (let i = 0; i < months; i++) {
    const from = startOfMonth(addMonths(startOfMonth(today), i));
    const to = endOfMonth(from);
    let e = 0;
    for (const c of contracts) {
      if (c.status !== "ACTIVE") continue;
      for (const s of c.schedule) if (s.dueDate >= from && s.dueDate <= to) e += Math.max(0, s.amount - s.paidAmount);
    }
    // просроченное прошлых месяцев учитываем в текущем
    if (i === 0) for (const c of contracts) if (c.status === "ACTIVE") for (const s of c.schedule) if (s.dueDate < from) e += Math.max(0, s.amount - s.paidAmount);
    out.push({ key: monthKey(from), expected: e });
  }
  return out;
}

export interface WithdrawBreakdown {
  cashboxesTotal: number;
  supplierDebt: number;
  investorPayoutsDue: number;
  freeCash: number;
  availableToWithdraw: number;
  summaryLine: string;
  shortfallReason: string | null;
}

/**
 * Прозрачный расчёт «Свободный капитал»:
 * В кассах − долг поставщикам − свободные деньги инвесторов (к выплате / в кассах).
 */
export function availableToWithdrawBreakdown(i: {
  cashboxesTotal: number;
  supplierDebt: number;
  investorPayoutsDue: number;
}): WithdrawBreakdown {
  const cashboxesTotal = i.cashboxesTotal;
  const supplierDebt = Math.max(0, i.supplierDebt);
  const investorPayoutsDue = Math.max(0, i.investorPayoutsDue);
  const freeCash = cashboxesTotal - supplierDebt - investorPayoutsDue;
  const availableToWithdraw = Math.max(0, freeCash);
  const summaryLine =
    "В кассах " +
    formatRub(cashboxesTotal) +
    " · поставщикам −" +
    formatRub(supplierDebt) +
    " · инвесторам −" +
    formatRub(investorPayoutsDue);

  let shortfallReason: string | null = null;
  if (freeCash <= 0) {
    if (cashboxesTotal <= 0) {
      shortfallReason = "В кассах пока нет свободных средств";
    } else if (supplierDebt > 0 && investorPayoutsDue > 0) {
      shortfallReason = "Деньги зарезервированы под долг поставщикам и выплаты инвесторам";
    } else if (supplierDebt > 0) {
      shortfallReason = "Деньги зарезервированы под долг поставщикам";
    } else if (investorPayoutsDue > 0) {
      shortfallReason = "Деньги зарезервированы под выплаты инвесторам";
    } else {
      shortfallReason = "Свободного остатка к изъятию пока нет";
    }
  }

  return {
    cashboxesTotal,
    supplierDebt,
    investorPayoutsDue,
    freeCash,
    availableToWithdraw,
    summaryLine,
    shortfallReason,
  };
}

/** Баланс инвестора: вложено − выплачено + начисленная доля прибыли (плюс свободный капитал, «к выплате» и т.д.). */
export function investorBalance(inv: Investor, contracts: FullContract[], txs: Pick<CashTransaction, "type" | "amount" | "investorId">[]) {
  return summarizeInvestor(inv, contracts, txs);
}
