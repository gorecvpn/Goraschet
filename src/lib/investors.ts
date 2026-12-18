// Инвесторы: партнёрство по прибыли (мудараба). Никаких процентов на вклад —
// инвестор получает оговорённую долю фактической прибыли по договорам, в которые вложены его деньги.
import { realizedProfit, shareOf } from "./money";

export const PPM = 1_000_000;

export interface FundingLike { investorId: string; amount: number; sharePpm: number; profitShareBp: number }

export interface ContractForInvest {
  id: string;
  status: "ACTIVE" | "CLOSED" | "CANCELLED";
  total: number;
  markup: number;
  price: number;
  downPayment: number;
  purchasePrice: number;
  payoffDiscount: number;
  investorId: string | null;
  payments: { amount: number }[];
  fundings?: FundingLike[];
}

export interface InvestorLike {
  id: string;
  profitShareBp: number;
  paused?: boolean;
  archived?: boolean;
  autoReinvestProfit?: boolean;
  autoReinvestReturns?: boolean;
}

export type TxLike = { type: string; amount: number; investorId: string | null };

const collectedOf = (c: ContractForInvest) => c.payments.reduce((s, p) => s + p.amount, 0);

/** Сколько денег нужно вложить в товар: закупка (или цена, если закупка не указана) минус первый взнос клиента. */
export function fundingNeed(c: Pick<ContractForInvest, "purchasePrice" | "price" | "downPayment">): number {
  return Math.max(0, (c.purchasePrice > 0 ? c.purchasePrice : c.price) - c.downPayment);
}

/**
 * Доли инвесторов в договоре. Если распределения нет, а в договоре выбран один инвестор
 * (прежний способ) — он владеет всем договором с его личной долей прибыли.
 */
export function investorParts(c: ContractForInvest, legacyShareBp: (investorId: string) => number | undefined): FundingLike[] {
  if (c.fundings && c.fundings.length) return c.fundings;
  if (c.investorId) {
    const bp = legacyShareBp(c.investorId);
    if (bp !== undefined) return [{ investorId: c.investorId, amount: fundingNeed(c), sharePpm: PPM, profitShareBp: bp }];
  }
  return [];
}

/** Какая часть рассрочки уже возвращена клиентом (0…1). Закрытый или отменённый договор — капитал вернулся полностью. */
export function repaidFraction(c: ContractForInvest): number {
  if (c.status !== "ACTIVE") return 1;
  const financed = c.total - c.downPayment - c.payoffDiscount;
  if (financed <= 0) return 1;
  const paid = Math.max(0, collectedOf(c) - c.downPayment);
  return Math.min(1, paid / financed);
}

export interface Position { contractId: string; capital: number; returned: number; inDeal: number; profit: number; sharePpm: number; profitShareBp: number }

/** Позиция инвестора в одном договоре: вложено, вернулось, ещё в работе, его прибыль. */
export function positionOf(c: ContractForInvest, part: FundingLike): Position {
  const returned = Math.round(part.amount * repaidFraction(c));
  const safeSharePpm = Math.max(0, Math.min(PPM, part.sharePpm));
  const safeProfitBp = Math.max(0, Math.min(10000, part.profitShareBp));
  const profit = c.status === "CANCELLED" ? 0 : shareOf(Math.round((realizedProfit(c, collectedOf(c)) * safeSharePpm) / PPM), safeProfitBp);
  return { contractId: c.id, capital: part.amount, returned, inDeal: c.status === "ACTIVE" ? part.amount - returned : 0, profit, sharePpm: safeSharePpm, profitShareBp: safeProfitBp };
}

export interface InvestorSummary {
  invested: number;
  paidOut: number;
  /** Начисленная доля прибыли */
  accrued: number;
  /** Вернувшийся из договоров капитал */
  returned: number;
  /** Капитал, который сейчас работает в договорах */
  inDeals: number;
  /** Капитал инвестора: вклад + прибыль − выплаты */
  balance: number;
  /** Свободно: капитал минус то, что в договорах */
  free: number;
  /** К выплате: прибыль и/или вернувшийся капитал, которые он не оставляет в обороте */
  payable: number;
  /** Сколько можно вложить в новые договоры */
  available: number;
  /** Доходность за всё время: прибыль к вкладу, сотые доли процента */
  yieldBp: number;
  positions: Position[];
}

export function summarizeInvestor(inv: InvestorLike, contracts: ContractForInvest[], txs: TxLike[], shareOfInvestor?: (id: string) => number | undefined): InvestorSummary {
  const legacy = shareOfInvestor ?? ((id: string) => (id === inv.id ? inv.profitShareBp : undefined));
  const invested = txs.filter((t) => t.investorId === inv.id && t.type === "INVESTOR_IN").reduce((s, t) => s + t.amount, 0);
  const paidOut = txs.filter((t) => t.investorId === inv.id && t.type === "INVESTOR_OUT").reduce((s, t) => s - t.amount, 0);
  const positions: Position[] = [];
  for (const c of contracts) {
    for (const part of investorParts(c, legacy)) if (part.investorId === inv.id) positions.push(positionOf(c, part));
  }
  const accrued = positions.reduce((s, p) => s + p.profit, 0);
  const returned = positions.reduce((s, p) => s + p.returned, 0);
  const inDeals = positions.reduce((s, p) => s + p.inDeal, 0);
  const balance = invested + accrued - paidOut;
  const free = balance - inDeals;
  const earmarked = (inv.autoReinvestProfit ? 0 : accrued) + (inv.autoReinvestReturns === false ? returned : 0);
  const payable = Math.max(0, Math.min(earmarked - paidOut, Math.max(0, free)));
  const available = inv.paused || inv.archived ? 0 : Math.max(0, free - payable);
  return { invested, paidOut, accrued, returned, inDeals, balance, free, payable, available, yieldBp: invested > 0 ? Math.round((accrued * 10000) / invested) : 0, positions };
}

/**
 * Распределение договора между инвесторами пропорционально их свободному капиталу.
 * Если свободного капитала больше, чем нужно, каждый вкладывает свою пропорцию;
 * если меньше — все вкладывают всё свободное, остальное — деньги компании.
 * Копейки распределяются методом наибольшего остатка, сумма долей точно равна вложенному.
 */
export function allocateFunding(need: number, pool: { investorId: string; available: number; profitShareBp: number }[]): FundingLike[] {
  const ok = pool.filter((p) => p.available > 0);
  const total = ok.reduce((s, p) => s + p.available, 0);
  if (need <= 0 || total <= 0) return [];
  const take = Math.min(need, total);
  const raw = ok.map((p) => {
    const exact = (take * p.available) / total;
    return { p, amount: Math.min(p.available, Math.floor(exact)), frac: exact - Math.floor(exact) };
  });
  let left = take - raw.reduce((s, r) => s + r.amount, 0);
  for (const r of [...raw].sort((a, b) => b.frac - a.frac)) {
    if (left <= 0) break;
    if (r.amount < r.p.available) { r.amount++; left--; }
  }
  // Распределяем sharePpm методом наибольшего остатка, чтобы сумма долей никогда не превышала 100% (PPM).
  const active = raw.filter((r) => r.amount > 0);
  const targetPpm = take === need ? PPM : Math.min(PPM, Math.round((take * PPM) / need));
  const ppmRaw = active.map((r) => {
    const exact = (r.amount * PPM) / need;
    return { r, ppm: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let ppmLeft = targetPpm - ppmRaw.reduce((s, x) => s + x.ppm, 0);
  if (ppmLeft > 0) {
    for (const x of [...ppmRaw].sort((a, b) => b.frac - a.frac)) {
      if (ppmLeft <= 0) break;
      x.ppm++;
      ppmLeft--;
    }
  } else if (ppmLeft < 0) {
    for (const x of [...ppmRaw].sort((a, b) => a.frac - b.frac)) {
      if (ppmLeft >= 0) break;
      if (x.ppm > 0) { x.ppm--; ppmLeft++; }
    }
  }
  return ppmRaw.map(({ r, ppm }) => ({
    investorId: r.p.investorId,
    amount: r.amount,
    sharePpm: ppm,
    profitShareBp: Math.max(0, Math.min(10000, r.p.profitShareBp)),
  }));
}

/** Доля каждого в общем капитале инвесторов, сотые доли процента. */
export function capitalShares(balances: { id: string; balance: number }[]): Map<string, number> {
  const total = balances.reduce((s, b) => s + Math.max(0, b.balance), 0);
  return new Map(balances.map((b) => [b.id, total > 0 ? Math.round((Math.max(0, b.balance) * 10000) / total) : 0]));
}
