import { addMonths, startOfMonth, endOfMonth } from "./dates";
import { monthKey } from "./stats";

export const AGING = [
  { label: "1–7 дн.", from: 1, to: 7 },
  { label: "8–30 дн.", from: 8, to: 30 },
  { label: "31–60 дн.", from: 31, to: 60 },
  { label: "61–90 дн.", from: 61, to: 90 },
  { label: "90+ дн.", from: 91, to: Infinity },
];

/** Просрочка по давности: сумма и число договоров в каждой корзине. */
export function agingBuckets(states: { overdueAmount: number; overdueDays: number }[]) {
  return AGING.map((b) => {
    const xs = states.filter((s) => s.overdueAmount > 0 && s.overdueDays >= b.from && s.overdueDays <= b.to);
    return { label: b.label, count: xs.length, sum: xs.reduce((a, s) => a + s.overdueAmount, 0) };
  });
}

type SaleLike = { status: string; startDate: Date; total: number; price: number; markup: number; purchasePrice: number };

/** Продажи по месяцам: сколько договоров, на какую сумму, средний чек и наценка. */
export function salesByMonth(contracts: SaleLike[], today: Date, months = 6) {
  const out: { key: string; count: number; total: number; markup: number; avg: number }[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const from = startOfMonth(addMonths(startOfMonth(today), -i));
    const to = endOfMonth(from);
    const xs = contracts.filter((c) => c.status !== "CANCELLED" && c.startDate >= from && c.startDate <= to);
    const total = xs.reduce((s, c) => s + c.total, 0);
    out.push({ key: monthKey(from), count: xs.length, total, markup: xs.reduce((s, c) => s + c.markup, 0), avg: xs.length ? Math.round(total / xs.length) : 0 });
  }
  return out;
}

type RelContract = { clientId: string; status: string; schedule: { dueDate: Date; amount: number; paidAmount: number; paidAt: Date | null }[] };

export interface Reliability { clientId: string; due: number; onTime: number; late: number; unpaid: number; scorePct: number | null; grade: "good" | "mid" | "risk" | "new" }

/**
 * Надёжность клиента по истории платежей: доля платежей, оплаченных в срок, среди тех, чей срок уже наступил.
 * Платёж «в срок» — полностью оплачен не позже даты по графику.
 */
export function clientReliability(contracts: RelContract[], today: Date): Map<string, Reliability> {
  const map = new Map<string, Reliability>();
  for (const c of contracts) {
    if (c.status === "CANCELLED") continue;
    const r = map.get(c.clientId) ?? { clientId: c.clientId, due: 0, onTime: 0, late: 0, unpaid: 0, scorePct: null, grade: "new" as const };
    for (const it of c.schedule) {
      if (it.dueDate.getTime() >= today.getTime() && it.paidAmount < it.amount) continue;
      r.due++;
      if (it.paidAmount >= it.amount && it.paidAt && it.paidAt.getTime() <= it.dueDate.getTime()) r.onTime++;
      else if (it.paidAmount >= it.amount) r.late++;
      else r.unpaid++;
    }
    map.set(c.clientId, r);
  }
  for (const r of map.values()) {
    r.scorePct = r.due ? Math.round((r.onTime * 100) / r.due) : null;
    r.grade = r.scorePct == null ? "new" : r.scorePct >= 90 && r.unpaid === 0 ? "good" : r.scorePct >= 60 ? "mid" : "risk";
  }
  return map;
}

export const GRADE_LABEL = { good: "надёжный", mid: "средний", risk: "рискованный", new: "нет истории" } as const;

/** Новые и повторные клиенты среди оформивших договор за период. */
export function newVsRepeat(contracts: { clientId: string; status: string; startDate: Date }[], from: Date, to: Date) {
  const live = contracts.filter((c) => c.status !== "CANCELLED");
  const inPeriod = new Set(live.filter((c) => c.startDate >= from && c.startDate <= to).map((c) => c.clientId));
  const before = new Set(live.filter((c) => c.startDate < from).map((c) => c.clientId));
  let repeat = 0;
  for (const id of inPeriod) if (before.has(id)) repeat++;
  return { total: inPeriod.size, repeat, fresh: inPeriod.size - repeat };
}

/** Долг перед поставщиком: закупки по договорам минус оплаты ему. */
export function supplierDebt(supplierId: string, contracts: { supplierId: string | null; status: string; purchasePrice: number }[], txs: { supplierId: string | null; type: string; amount: number }[]) {
  const purchased = contracts.filter((c) => c.supplierId === supplierId && c.status !== "CANCELLED").reduce((s, c) => s + c.purchasePrice, 0);
  const paid = txs.filter((t) => t.supplierId === supplierId && (t.type === "PURCHASE" || t.type === "SUPPLIER_PAYMENT")).reduce((s, t) => s - t.amount, 0);
  return { purchased, paid, debt: purchased - paid };
}
