import type { Contract, ScheduleItem, Payment, Investor, CashTransaction } from "@prisma/client";
import { overdueInfo, realizedProfit, shareOf } from "./money";
import { addMonths, startOfMonth, endOfMonth } from "./dates";

export type FullContract = Contract & { schedule: ScheduleItem[]; payments: Payment[]; investor?: Investor | null };

export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
export const MONTHS_RU = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
export const monthLabel = (key: string) => MONTHS_RU[parseInt(key.slice(5, 7), 10) - 1] + " " + key.slice(2, 4);

export function collected(c: FullContract) {
  return c.payments.reduce((s, p) => s + p.amount, 0);
}

export function contractState(c: FullContract, today: Date) {
  const info = overdueInfo(c.schedule, today);
  return { ...info, collected: collected(c), remaining: c.status === "ACTIVE" ? info.remaining : 0 };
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
      if (c.investor) investorShare += shareOf(m, c.investor.profitShareBp);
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

export function forecast(contracts: FullContract[], today: Date, months = 6) {
  const out: { key: string; expected: number }[] = [];
  for (let i = 0; i < months; i++) {
    const from = startOfMonth(addMonths(startOfMonth(today), i));
    const to = endOfMonth(from);
    let e = 0;
    for (const c of contracts) {
      if (c.status !== "ACTIVE") continue;
      for (const s of c.schedule) if (s.dueDate >= from && s.dueDate <= to) e += s.amount - s.paidAmount;
    }
    // просроченное прошлых месяцев учитываем в текущем
    if (i === 0) for (const c of contracts) if (c.status === "ACTIVE") for (const s of c.schedule) if (s.dueDate < from) e += s.amount - s.paidAmount;
    out.push({ key: monthKey(from), expected: e });
  }
  return out;
}

/** Баланс инвестора: вложено − возвращено/выплачено + начисленная доля прибыли. */
export function investorBalance(inv: Investor, contracts: FullContract[], txs: Pick<CashTransaction, "type" | "amount" | "investorId">[]) {
  const invested = txs.filter((t) => t.investorId === inv.id && t.type === "INVESTOR_IN").reduce((s, t) => s + t.amount, 0);
  const paidOut = txs.filter((t) => t.investorId === inv.id && t.type === "INVESTOR_OUT").reduce((s, t) => s - t.amount, 0);
  let accrued = 0;
  for (const c of contracts) {
    if (c.investorId !== inv.id || c.status === "CANCELLED") continue;
    accrued += shareOf(realizedProfit(c, collected(c)), inv.profitShareBp);
  }
  return { invested, paidOut, accrued, balance: invested + accrued - paidOut };
}
