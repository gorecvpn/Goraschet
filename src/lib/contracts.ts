import type { Tx } from "./db";
import { allocate } from "./money";

/**
 * Пересчитывает оплаты по графику договора из всех поступлений.
 * Вызывается после любой оплаты, удаления оплаты или досрочного погашения —
 * так график всегда совпадает с суммой поступлений.
 */
export async function recalcContract(tx: Tx, contractId: string) {
  const c = await tx.contract.findUniqueOrThrow({
    where: { id: contractId },
    include: { schedule: { orderBy: { index: "asc" } }, payments: true },
  });
  const credits = c.payments.filter((p) => p.kind !== "DOWN_PAYMENT").map((p) => ({ amount: p.amount, date: p.date }));
  if (c.payoffDiscount > 0 && c.closedAt) credits.push({ amount: c.payoffDiscount, date: c.closedAt });
  const res = allocate(c.schedule, credits);
  for (let i = 0; i < c.schedule.length; i++) {
    const it = c.schedule[i];
    const paidAt = res.paidAt[i];
    if (it.paidAmount !== res.paid[i] || (it.paidAt?.getTime() ?? null) !== (paidAt?.getTime() ?? null)) {
      await tx.scheduleItem.update({ where: { id: it.id }, data: { paidAmount: res.paid[i], paidAt } });
    }
  }
  const remaining = c.schedule.reduce((s, it, i) => s + it.amount - res.paid[i], 0);
  if (c.status === "ACTIVE" && remaining === 0) {
    const last = res.paidAt.filter(Boolean).sort((a, b) => b!.getTime() - a!.getTime())[0] ?? new Date();
    await tx.contract.update({ where: { id: c.id }, data: { status: "CLOSED", closedAt: c.closedAt ?? last } });
  } else if (c.status === "CLOSED" && remaining > 0) {
    await tx.contract.update({ where: { id: c.id }, data: { status: "ACTIVE", closedAt: null, payoffDiscount: 0 } });
  }
  return { remaining, overpaid: res.overpaid };
}

export const CONTRACT_STATUS_LABEL = { ACTIVE: "Действует", CLOSED: "Закрыт", CANCELLED: "Отменён" } as const;
export const PAYMENT_KIND_LABEL = { DOWN_PAYMENT: "Первый взнос", REGULAR: "Платёж", EARLY_PAYOFF: "Досрочное погашение", MIGRATED: "Перенос (оплачено ранее)" } as const;
