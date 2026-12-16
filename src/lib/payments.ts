import { prisma } from "./db";
import type { CurrentUser } from "./auth";
import { contractScope, cashboxScope, canDelete } from "./access";
import { recalcContract } from "./contracts";
import { audit } from "./audit";
import { overdueInfo, earlyPayoff, moveDue } from "./money";
import { todayDate } from "./dates";

async function getCashbox(u: CurrentUser, cashboxId: string) {
  const b = await prisma.cashbox.findFirst({ where: { id: cashboxId, ...cashboxScope(u) } });
  if (!b) throw new Error("Касса не найдена или недоступна");
  return b;
}

async function getActiveContract(u: CurrentUser, contractId: string) {
  const c = await prisma.contract.findFirst({ where: { id: contractId, ...contractScope(u) }, include: { schedule: true, client: true } });
  if (!c) throw new Error("Договор не найден");
  if (c.status !== "ACTIVE") throw new Error("Договор не активен");
  return c;
}

export async function addPayment(u: CurrentUser, p: { contractId: string; amount: number; cashboxId: string; date: Date; note?: string | null }) {
  if (p.amount <= 0) throw new Error("Сумма должна быть больше нуля");
  const c = await getActiveContract(u, p.contractId);
  await getCashbox(u, p.cashboxId);
  const remaining = overdueInfo(c.schedule, todayDate()).remaining;
  if (p.amount > remaining) throw new Error("Сумма больше остатка по договору (" + (remaining / 100).toFixed(2) + " ₽). Для полного закрытия используйте досрочное погашение.");
  const payment = await prisma.$transaction(async (tx) => {
    const pay = await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, cashboxId: p.cashboxId, userId: u.id, amount: p.amount, date: p.date, note: p.note ?? null, kind: "REGULAR" } });
    await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: p.cashboxId, type: "PAYMENT", amount: p.amount, date: p.date, paymentId: pay.id, userId: u.id, note: "Оплата по договору №" + c.number + " — " + c.client.fullName } });
    await recalcContract(tx, c.id);
    await audit(u, "payment.create", "payment", pay.id, { contract: c.number, amount: p.amount }, tx);
    return pay;
  });
  return payment;
}

export async function deletePayment(u: CurrentUser, paymentId: string) {
  if (!canDelete(u)) throw new Error("Нет права удалять оплаты");
  const pay = await prisma.payment.findFirst({ where: { id: paymentId, orgId: u.orgId, contract: contractScope(u) }, include: { contract: true } });
  if (!pay) throw new Error("Оплата не найдена");
  if (pay.contract.status === "CANCELLED") throw new Error("Договор отменён");
  await prisma.$transaction(async (tx) => {
    if (pay.kind === "EARLY_PAYOFF") await tx.contract.update({ where: { id: pay.contractId }, data: { payoffDiscount: 0, closedAt: null, status: "ACTIVE" } });
    await tx.payment.delete({ where: { id: pay.id } });
    await recalcContract(tx, pay.contractId);
    await audit(u, "payment.delete", "payment", pay.id, { contract: pay.contract.number, amount: pay.amount, kind: pay.kind }, tx);
  });
  return pay.contractId;
}

export async function payoff(u: CurrentUser, p: { contractId: string; discount: number; cashboxId: string | null; date: Date }) {
  const c = await getActiveContract(u, p.contractId);
  const remaining = overdueInfo(c.schedule, todayDate()).remaining;
  const { toPay, discount } = earlyPayoff(remaining, p.discount);
  if (discount > 0 && u.role !== "OWNER") throw new Error("Скидку при досрочном погашении может дать только владелец");
  if (toPay > 0) {
    if (!p.cashboxId) throw new Error("Выберите кассу");
    await getCashbox(u, p.cashboxId);
  }
  await prisma.$transaction(async (tx) => {
    if (toPay > 0) {
      const pay = await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, cashboxId: p.cashboxId, userId: u.id, amount: toPay, date: p.date, kind: "EARLY_PAYOFF", note: discount ? "Скидка " + (discount / 100).toFixed(2) + " ₽" : null } });
      await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: p.cashboxId!, type: "PAYMENT", amount: toPay, date: p.date, paymentId: pay.id, userId: u.id, note: "Досрочное погашение №" + c.number + " — " + c.client.fullName } });
    }
    await tx.contract.update({ where: { id: c.id }, data: { payoffDiscount: discount, closedAt: p.date } });
    await recalcContract(tx, c.id);
    await audit(u, "contract.payoff", "contract", c.id, { number: c.number, paid: toPay, discount }, tx);
  });
}

export async function rescheduleItem(u: CurrentUser, contractId: string, itemId: string, newDate: Date) {
  const c = await getActiveContract(u, contractId);
  const items = [...c.schedule].sort((a, b) => a.index - b.index);
  const idx = items.findIndex((i) => i.id === itemId);
  const moved = moveDue(items, idx, newDate);
  const old = items[idx];
  await prisma.$transaction(async (tx) => {
    await tx.scheduleItem.deleteMany({ where: { contractId: c.id } });
    await tx.scheduleItem.createMany({ data: moved.map((m, i) => ({ contractId: c.id, index: i + 1, dueDate: m.dueDate, amount: m.amount })) });
    await recalcContract(tx, c.id);
    await audit(u, "contract.update", "contract", c.id, { number: c.number, move: { from: old.dueDate.toISOString().slice(0, 10), to: newDate.toISOString().slice(0, 10), amount: old.amount - old.paidAmount } }, tx);
  });
}
