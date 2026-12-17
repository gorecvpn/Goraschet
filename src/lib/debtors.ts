import { diffDays, todayDate, APP_TZ } from "./dates";

export interface ContactLike { type: string; createdAt: Date; promiseDate: Date | null; promiseAmount: number | null }

export interface DebtorStatus {
  lastContactAt: Date | null;
  /** Дней с последнего контакта (null — контакта не было) */
  daysSinceContact: number | null;
  promise: ContactLike | null;
  /** Обещание выполнено: после него пришло не меньше обещанного */
  promiseKept: boolean;
  /** Есть действующее обещание (дата ещё не наступила или сегодня) */
  promised: boolean;
  /** Срок обещания прошёл, а денег нет */
  broken: boolean;
  /** Давно не связывались (больше недели или никогда) */
  noContact: boolean;
  /** Надо связаться сегодня */
  contactToday: boolean;
  /** Почему надо связаться (для подсказки) */
  reason: string | null;
}

const dayOf = (d: Date) => todayDate(APP_TZ, d);

/**
 * Состояние работы с должником. Только учёт контактов и обещаний — никаких штрафов.
 * «Связаться сегодня»: обещание нарушено, срок обещания сегодня, или с просрочкой не связывались 3+ дня.
 */
export function debtorStatus(i: { overdueAmount: number; contacts: ContactLike[]; payments: { date: Date; amount: number }[]; today: Date }): DebtorStatus {
  const contacts = [...i.contacts].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const last = contacts[0] ?? null;
  const daysSinceContact = last ? diffDays(i.today, dayOf(last.createdAt)) : null;
  const promise = contacts.find((k) => k.type === "PROMISE" && k.promiseDate) ?? null;
  let promiseKept = false;
  if (promise) {
    const since = dayOf(promise.createdAt);
    const paid = i.payments.filter((p) => p.date.getTime() >= since.getTime()).reduce((s, p) => s + p.amount, 0);
    promiseKept = paid > 0 && paid >= (promise.promiseAmount ?? 1);
  }
  const promised = !!promise && !promiseKept && promise.promiseDate!.getTime() >= i.today.getTime();
  const broken = !!promise && !promiseKept && promise.promiseDate!.getTime() < i.today.getTime() && i.overdueAmount > 0;
  const hasDebt = i.overdueAmount > 0;
  const noContact = hasDebt && (daysSinceContact == null || daysSinceContact > 7);
  const contactedToday = daysSinceContact === 0;
  let reason: string | null = null;
  if (hasDebt && !contactedToday) {
    if (broken) reason = "обещание нарушено";
    else if (promised && promise!.promiseDate!.getTime() === i.today.getTime()) reason = "сегодня срок обещания";
    else if (!promised && (daysSinceContact == null || daysSinceContact >= 3)) reason = daysSinceContact == null ? "ещё не связывались" : "нет контакта " + daysSinceContact + " дн.";
  }
  return { lastContactAt: last?.createdAt ?? null, daysSinceContact, promise, promiseKept, promised, broken, noContact, contactToday: reason != null, reason };
}

/** Приоритет обзвона: просроченная сумма × дни просрочки (в рублях·днях). */
export const riskScore = (overdueAmount: number, overdueDays: number) => Math.round((overdueAmount / 100) * Math.max(1, overdueDays));
