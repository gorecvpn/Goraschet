// Вся денежная логика — в целых копейках. Процентов и штрафов нет:
// наценка фиксируется при оформлении договора и потом не меняется (мурабаха).
import { addMonths, addDays, diffDays } from "./dates";

export function formatRub(kopecks: number | null | undefined): string {
  const raw = kopecks ?? 0;
  const k = Number.isFinite(raw) ? Math.round(raw) : 0;
  const sign = k < 0 ? "−" : "";
  const abs = Math.abs(k);
  const rub = Math.floor(abs / 100);
  const kop = abs % 100;
  const rubStr = rub.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0");
  return sign + rubStr + (kop ? "," + kop.toString().padStart(2, "0") : "") + "\u00a0₽";
}

/** "12 345,50" / "12345.5" / "12 345" -> копейки. */
export function parseRub(input: string | null | undefined): number {
  const s = (input ?? "").toString().replace(/[\s\u00a0₽]/g, "").replace(",", ".");
  if (s === "") return 0;
  if (!/^-?\d+(\.\d{0,2})?$/.test(s)) throw new Error("Неверная сумма: " + input);
  const [r, k = ""] = s.replace("-", "").split(".");
  const v = parseInt(r, 10) * 100 + parseInt((k + "00").slice(0, 2), 10);
  return s.startsWith("-") ? -v : v;
}

/** Проценты в сотых долях: "25" -> 2500, "12,5" -> 1250. */
export function parsePercentBp(input: string | null | undefined): number {
  const s = (input ?? "").toString().trim().replace(",", ".").replace("%", "");
  if (s === "") return 0;
  if (!/^\d+(\.\d{0,2})?$/.test(s)) throw new Error("Неверный процент: " + input);
  return Math.round(parseFloat(s) * 100);
}

export function formatBp(bp: number): string {
  return (bp / 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + "%";
}

export function roundToStep(value: number, step: number): number {
  if (step <= 1) return Math.round(value);
  return Math.round(value / step) * step;
}

export type MarkupPeriodT = "MONTH" | "TERM";
export type MarkupBaseT = "REMAINDER" | "PRICE";
export type RoundingMode = "LAST" | "EQUAL";

export interface ContractCalcInput {
  price: number;
  downPayment: number;
  termMonths: number;
  /** Ставка наценки, сотые доли процента (400 = 4%) */
  markupBp?: number;
  /** MONTH — ставка в месяц (умножается на срок), TERM — за весь срок */
  period?: MarkupPeriodT;
  /** От чего считать: остаток после взноса или цена товара */
  base?: MarkupBaseT;
  /** Наценка, введённая вручную (копейки) — имеет приоритет над ставкой */
  markupOverride?: number | null;
  /** Шаг округления платежа в копейках: 1 — без округления, 10000 — до 100 ₽ */
  roundTo?: number;
  /** LAST — разницу забирает последний платёж; EQUAL — все платежи равные, наценка подстраивается */
  mode?: RoundingMode;
  /** Гибкий срок: платежи каждые N дней; termMonths тогда — число платежей. Ставка «в месяц» считается по фактической длине срока (дни / 30). */
  intervalDays?: number | null;
}

export interface ContractCalc {
  markup: number;
  total: number;
  financed: number;
  monthly: number;
  lastPayment: number;
  /** Эффективная наценка за весь срок, сотые доли процента от цены товара */
  markupOfPriceBp: number;
  amounts: number[];
}

/** Наценка фиксируется сразу за весь срок и потом не меняется. */
export function calcContract(i: ContractCalcInput): ContractCalc {
  const roundTo = Math.max(1, i.roundTo ?? 100);
  if (!Number.isInteger(i.price) || i.price <= 0) throw new Error("Цена должна быть больше нуля");
  if (!Number.isInteger(i.downPayment) || i.downPayment < 0) throw new Error("Первый взнос не может быть отрицательным");
  if (i.downPayment > i.price) throw new Error("Первый взнос больше цены товара");
  if (!Number.isInteger(i.termMonths) || i.termMonths < 1 || i.termMonths > 120) throw new Error("Срок — от 1 до 120 месяцев");
  let markup: number;
  if (i.markupOverride != null) {
    if (!Number.isInteger(i.markupOverride) || i.markupOverride < 0) throw new Error("Наценка не может быть отрицательной");
    markup = i.markupOverride;
  } else {
    const bp = i.markupBp ?? 0;
    if (bp < 0) throw new Error("Наценка не может быть отрицательной");
    const baseAmount = (i.base ?? "REMAINDER") === "PRICE" ? i.price : i.price - i.downPayment;
    const mult = (i.period ?? "TERM") === "MONTH" ? termInMonths(i.termMonths, i.intervalDays) : 1;
    markup = roundToStep((baseAmount * bp * mult) / 10000, 100);
  }
  if (i.mode === "EQUAL" && i.markupOverride == null) {
    const financedRaw = i.price - i.downPayment + markup;
    let monthly = roundToStep(financedRaw / i.termMonths, roundTo);
    if (monthly * i.termMonths + i.downPayment < i.price) monthly = Math.ceil((i.price - i.downPayment) / i.termMonths / roundTo) * roundTo;
    markup = monthly * i.termMonths + i.downPayment - i.price;
  }
  const total = i.price + markup;
  const financed = total - i.downPayment;
  const amounts = splitAmounts(financed, i.termMonths, roundTo);
  return {
    markup, total, financed, amounts,
    monthly: amounts[0] ?? 0,
    lastPayment: amounts[amounts.length - 1] ?? 0,
    markupOfPriceBp: Math.round((markup * 10000) / i.price),
  };
}

/** Длина срока в месяцах: обычный — число месяцев, гибкий — дни / 30 (с точностью до сотых). */
export function termInMonths(count: number, intervalDays?: number | null): number {
  if (!intervalDays) return count;
  return Math.round(((count * intervalDays) / 30) * 100) / 100;
}

/** Проверка гибкого срока: шаг 1–90 дней, до 365 платежей. */
export function validateInterval(count: number, intervalDays: number | null | undefined) {
  if (intervalDays == null) return;
  if (!Number.isInteger(intervalDays) || intervalDays < 1 || intervalDays > 90) throw new Error("Шаг платежей — от 1 до 90 дней");
  if (!Number.isInteger(count) || count < 1 || count > 365) throw new Error("Платежей — от 1 до 365");
}

export interface TariffLike { id: string; minMonths: number; maxMonths: number; minDownBp: number; isDefault: boolean; active: boolean }

/** Подбор тарифа: подходит по сроку и доле взноса; из подходящих — с наибольшим порогом взноса, затем по умолчанию. */
export function pickTariff<T extends TariffLike>(tariffs: T[], termMonths: number, price: number, downPayment: number): T | null {
  const downBp = price > 0 ? Math.floor((downPayment * 10000) / price) : 0;
  const ok = tariffs.filter((t) => t.active && t.minMonths <= termMonths && termMonths <= t.maxMonths && downBp >= t.minDownBp);
  ok.sort((x, y) => y.minDownBp - x.minDownBp || Number(y.isDefault) - Number(x.isDefault));
  return ok[0] ?? null;
}

/**
 * Тариф для витрины при любом сроке (в т.ч. введённом вручную):
 * 1) подходящий по сроку и взносу; 2) тариф по умолчанию; 3) подходящий по сроку (даже если взнос меньше минимального);
 * 4) тариф, чей диапазон сроков ближе всего к выбранному. Так предварительный расчёт на витрине не пропадает.
 */
export function pickStorefrontTariff<T extends TariffLike>(tariffs: T[], termMonths: number, price: number, downPayment: number): T | null {
  const exact = pickTariff(tariffs, termMonths, price, downPayment);
  if (exact) return exact;
  const active = tariffs.filter((t) => t.active);
  const def = active.find((t) => t.isDefault);
  if (def) return def;
  const inRange = active.filter((t) => t.minMonths <= termMonths && termMonths <= t.maxMonths);
  if (inRange.length) return inRange.sort((x, y) => y.minDownBp - x.minDownBp)[0];
  if (!active.length) return null;
  const dist = (t: T) => (termMonths < t.minMonths ? t.minMonths - termMonths : termMonths > t.maxMonths ? termMonths - t.maxMonths : 0);
  return [...active].sort((x, y) => dist(x) - dist(y) || y.minDownBp - x.minDownBp)[0];
}

/** Делит сумму на n платежей: все равные (округлённые до шага), разница — в последний. */
export function splitAmounts(total: number, n: number, roundTo = 100): number[] {
  if (total <= 0) return [];
  if (n < 1) throw new Error("Количество платежей должно быть больше нуля");
  let base = Math.round(total / n / roundTo) * roundTo;
  if (base * (n - 1) >= total || base === 0) base = Math.floor(total / n / roundTo) * roundTo;
  if (base === 0) base = Math.floor(total / n);
  const out = Array.from({ length: n }, () => base);
  out[n - 1] = total - base * (n - 1);
  return out;
}

export interface ScheduleDraftItem { index: number; dueDate: Date; amount: number }

export function generateSchedule(financed: number, termMonths: number, firstDueDate: Date, roundTo = 100, intervalDays?: number | null): ScheduleDraftItem[] {
  const anchor = firstDueDate.getUTCDate();
  return splitAmounts(financed, termMonths, roundTo).map((amount, idx) => ({
    index: idx + 1,
    dueDate: intervalDays ? addDays(firstDueDate, idx * intervalDays) : addMonths(firstDueDate, idx, anchor),
    amount,
  }));
}

export interface Credit { amount: number; date: Date }
export interface AllocItem { amount: number }
export interface AllocResult { paid: number[]; paidAt: (Date | null)[]; overpaid: number }

/**
 * Распределяет поступления по графику: сначала гасится самый ранний неоплаченный платёж.
 * Частичные оплаты допускаются. Возвращает оплаченную сумму по каждому пункту и дату полного погашения.
 */
export function allocate(items: AllocItem[], credits: Credit[]): AllocResult {
  const sorted = [...credits].sort((a, b) => a.date.getTime() - b.date.getTime());
  const paid = items.map(() => 0);
  const paidAt: (Date | null)[] = items.map(() => null);
  let i = 0;
  let overpaid = 0;
  for (const c of sorted) {
    if (!Number.isFinite(c.amount) || c.amount < 0) throw new Error("Отрицательная оплата");
    let left = Math.round(c.amount);
    while (left > 0 && i < items.length) {
      const need = items[i].amount - paid[i];
      const take = Math.min(need, left);
      paid[i] += take;
      left -= take;
      if (paid[i] === items[i].amount) {
        paidAt[i] = c.date;
        i++;
      }
    }
    overpaid += left;
  }
  // пункты с нулевой суммой считаем оплаченными
  return { paid, paidAt, overpaid };
}

export interface ScheduleState { dueDate: Date; amount: number; paidAmount: number }

export interface OverdueInfo {
  overdueAmount: number;
  overdueDays: number;
  overdueCount: number;
  oldestDue: Date | null;
  remaining: number;
  nextDue: { dueDate: Date; amount: number } | null;
}

/** Просрочка: платежи с датой раньше сегодняшней, оплаченные не полностью. Штрафы не начисляются. */
export function overdueInfo(items: ScheduleState[], today: Date): OverdueInfo {
  let overdueAmount = 0, overdueCount = 0, remaining = 0;
  let oldestDue: Date | null = null;
  let nextDue: OverdueInfo["nextDue"] = null;
  const sorted = [...items].sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  for (const it of sorted) {
    const left = it.amount - it.paidAmount;
    if (left <= 0) continue;
    remaining += left;
    if (it.dueDate.getTime() < today.getTime()) {
      overdueAmount += left;
      overdueCount++;
      if (!oldestDue) oldestDue = it.dueDate;
    } else if (!nextDue) {
      nextDue = { dueDate: it.dueDate, amount: left };
    }
  }
  return { overdueAmount, overdueCount, oldestDue, overdueDays: oldestDue ? diffDays(today, oldestDue) : 0, remaining, nextDue };
}

/** Досрочное погашение: клиент платит остаток; продавец может по своему решению сделать скидку (ибра). */
export function earlyPayoff(remaining: number, discount: number): { toPay: number; discount: number } {
  if (!Number.isInteger(discount) || discount < 0) throw new Error("Скидка не может быть отрицательной");
  if (discount > remaining) throw new Error("Скидка больше остатка долга");
  return { toPay: remaining - discount, discount };
}

/**
 * Прибыль, полученная из оплат: доля маржи в каждой поступившей сумме.
 * Маржа = сумма договора − скидка − закупочная цена (если закупка не указана — наценка).
 */
export function realizedProfit(c: { total: number; markup: number; purchasePrice: number; payoffDiscount: number }, collected: number): number {
  const effTotal = c.total - c.payoffDiscount;
  if (effTotal <= 0 || !Number.isFinite(collected) || collected <= 0) return 0;
  const bounded = Math.min(collected, effTotal);
  const margin = c.purchasePrice > 0 ? effTotal - c.purchasePrice : c.markup - c.payoffDiscount;
  return Math.round((bounded * margin) / effTotal);
}

export function shareOf(amount: number, bp: number): number {
  return Math.round((amount * bp) / 10000);
}

export interface MovableItem { dueDate: Date; amount: number; paidAmount: number }

/**
 * Перенос даты платежа (без каких-либо доплат). Остальные платежи остаются на местах.
 * Если по платежу уже внесена часть, на новую дату переносится только остаток.
 * Возвращает новый график, отсортированный по датам.
 */
export function moveDue(items: MovableItem[], idx: number, newDate: Date): MovableItem[] {
  const it = items[idx];
  if (!it) throw new Error("Платёж не найден");
  const left = it.amount - it.paidAmount;
  if (left <= 0) throw new Error("Платёж уже оплачен");
  const out = items.map((x) => ({ ...x }));
  if (it.paidAmount > 0) {
    out[idx] = { ...it, amount: it.paidAmount };
    out.push({ dueDate: newDate, amount: left, paidAmount: 0 });
  } else {
    out[idx] = { ...it, dueDate: newDate };
  }
  return out.sort((x, y) => x.dueDate.getTime() - y.dueDate.getTime());
}

/** Делит частично оплаченный платёж: оплаченная часть остаётся на старой дате, остаток получает новую. */
function moveLeft(it: MovableItem, newDate: Date): MovableItem[] {
  const left = it.amount - it.paidAmount;
  if (left <= 0) return [it];
  if (it.paidAmount > 0) return [{ ...it, amount: it.paidAmount }, { dueDate: newDate, amount: left, paidAmount: 0 }];
  return [{ ...it, dueDate: newDate }];
}

/**
 * Отсрочка графика: все неоплаченные платежи сдвигаются на N месяцев или дней.
 * Сумма договора не меняется — никаких доплат за отсрочку.
 */
export function shiftUnpaid(items: MovableItem[], by: { months?: number; days?: number }): MovableItem[] {
  const m = by.months ?? 0, dd = by.days ?? 0;
  if (!Number.isInteger(m) || !Number.isInteger(dd) || m < 0 || dd < 0 || (m === 0 && dd === 0) || m > 24 || dd > 365) throw new Error("Отсрочка — от 1 дня до 365 дней или от 1 до 24 месяцев");
  const out = items.flatMap((it) => moveLeft(it, m ? addMonths(it.dueDate, m, it.dueDate.getUTCDate()) : addDays(it.dueDate, dd)));
  return out.sort((x, y) => x.dueDate.getTime() - y.dueDate.getTime());
}

/** Новый день оплаты для будущих платежей (просроченные остаются как есть). День 1–28, чтобы был в каждом месяце. */
export function setPayDay(items: MovableItem[], day: number, today: Date): MovableItem[] {
  if (!Number.isInteger(day) || day < 1 || day > 28) throw new Error("День оплаты — от 1 до 28");
  const out = items.flatMap((it) => {
    if (it.amount - it.paidAmount <= 0 || it.dueDate.getTime() < today.getTime()) return [it];
    let nd = new Date(Date.UTC(it.dueDate.getUTCFullYear(), it.dueDate.getUTCMonth(), day));
    if (nd.getTime() < today.getTime()) nd = addMonths(nd, 1, day);
    return moveLeft(it, nd);
  });
  return out.sort((x, y) => x.dueDate.getTime() - y.dueDate.getTime());
}

/** Лимиты сообщений о просроченном долге (230-ФЗ): не более 2 в сутки, 4 в неделю, 16 в месяц. */
export const DEBT_MSG_LIMITS = { day: 2, week: 4, month: 16 };

export function canSendDebtMessage(sentAt: Date[], now: Date, limits = DEBT_MSG_LIMITS): boolean {
  const ago = (d: number) => now.getTime() - d * 86400000;
  const inDay = sentAt.filter((t) => t.getTime() > ago(1)).length;
  const inWeek = sentAt.filter((t) => t.getTime() > ago(7)).length;
  const inMonth = sentAt.filter((t) => t.getTime() > ago(30)).length;
  return inDay < limits.day && inWeek < limits.week && inMonth < limits.month;
}

/** Час в заданном часовом поясе. */
export function hourIn(tz: string, now: Date): number {
  return parseInt(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).format(now), 10);
}

/** Простой скоринг заявки: 0–100. Без процентов и «кредитных» штрафов — только оценка риска. */
export function scoreApplication(i: { monthly: number; monthlyIncome?: number | null; downPayment: number; price: number; blacklistHits: number; activeDebtElsewhere?: number; guarantors: number; minIncomeRatio?: number }): { score: number; notes: string[] } {
  let score = 60;
  const notes: string[] = [];
  const ratio = i.minIncomeRatio ?? 200;
  if (i.blacklistHits > 0) { score -= 50; notes.push("Есть записи в общем чёрном списке: " + i.blacklistHits); }
  if (i.monthlyIncome && i.monthly > 0) {
    const r = Math.floor((i.monthlyIncome * 100) / i.monthly);
    if (r >= ratio * 2) { score += 20; notes.push("Доход значительно выше платежа"); }
    else if (r >= ratio) { score += 10; notes.push("Доход покрывает платёж"); }
    else { score -= 20; notes.push("Доход ниже рекомендуемого к платежу"); }
  } else notes.push("Доход не указан");
  const downShare = i.price > 0 ? (i.downPayment * 100) / i.price : 0;
  if (downShare >= 30) { score += 10; notes.push("Первый взнос от 30%"); }
  else if (downShare === 0) { score -= 5; notes.push("Без первого взноса"); }
  if (i.guarantors > 0) { score += 5 * Math.min(2, i.guarantors); notes.push("Поручители: " + i.guarantors); }
  if (i.activeDebtElsewhere && i.activeDebtElsewhere > 0) { score -= 15; notes.push("Есть просрочка по другим договорам"); }
  return { score: Math.max(0, Math.min(100, score)), notes };
}
