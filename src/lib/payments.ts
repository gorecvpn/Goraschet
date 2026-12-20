import { prisma } from "./db";
import type { CurrentUser } from "./auth";
import { contractScope, cashboxScope, canDelete } from "./access";
import { recalcContract } from "./contracts";
import { audit } from "./audit";
import { overdueInfo, earlyPayoff, moveDue, shiftUnpaid, setPayDay, type MovableItem } from "./money";
import { todayDate, toISODate } from "./dates";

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

export async function addPayment(
  u: CurrentUser,
  p: {
    contractId: string;
    amount: number;
    cashboxId: string;
    date: Date;
    note?: string | null;
    clientOpId?: string | null;
    offlineSync?: { clientCreatedAt?: string };
  },
) {
  if (!Number.isInteger(p.amount) || p.amount <= 0) throw new Error("Сумма должна быть больше нуля");
  const c = await getActiveContract(u, p.contractId);
  const box = await getCashbox(u, p.cashboxId);
  const remaining = overdueInfo(c.schedule, todayDate()).remaining;
  if (p.amount > remaining) throw new Error("Сумма больше остатка по договору (" + (remaining / 100).toFixed(2) + " ₽). Для полного закрытия используйте досрочное погашение.");
  const payment = await prisma.$transaction(async (tx) => {
    const pay = await tx.payment.create({
      data: {
        orgId: u.orgId,
        contractId: c.id,
        cashboxId: p.cashboxId,
        userId: u.id,
        amount: p.amount,
        date: p.date,
        note: p.note ?? null,
        clientOpId: p.clientOpId ?? null,
        kind: "REGULAR",
      },
    });
    await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: p.cashboxId, type: "PAYMENT", amount: p.amount, date: p.date, paymentId: pay.id, userId: u.id, note: "Оплата по договору №" + c.number + " — " + c.client.fullName } });
    await recalcContract(tx, c.id);
    await audit(
      u,
      "payment.create",
      "payment",
      pay.id,
      {
        contract: c.number,
        client: c.client.fullName,
        amount: p.amount,
        cashbox: box.name,
        date: toISODate(p.date),
        ...(p.note ? { note: p.note } : {}),
        ...(p.offlineSync
          ? {
              offlineSync: true,
              clientOpId: p.clientOpId ?? null,
              clientCreatedAt: p.offlineSync.clientCreatedAt ?? null,
            }
          : {}),
      },
      tx,
    );
    return pay;
  });
  return payment;
}

export async function deletePayment(u: CurrentUser, paymentId: string) {
  if (!canDelete(u)) throw new Error("Нет права удалять оплаты");
  const pay = await prisma.payment.findFirst({ where: { id: paymentId, orgId: u.orgId, contract: contractScope(u) }, include: { contract: { include: { client: true } }, cashbox: true } });
  if (!pay) throw new Error("Оплата не найдена");
  if (pay.contract.status === "CANCELLED") throw new Error("Договор отменён");
  await prisma.$transaction(async (tx) => {
    if (pay.kind === "EARLY_PAYOFF") await tx.contract.update({ where: { id: pay.contractId }, data: { payoffDiscount: 0, closedAt: null, status: "ACTIVE" } });
    await tx.payment.delete({ where: { id: pay.id } });
    await recalcContract(tx, pay.contractId);
    await audit(u, "payment.delete", "payment", pay.id, { contract: pay.contract.number, client: pay.contract.client.fullName, amount: pay.amount, kind: pay.kind, cashbox: pay.cashbox?.name ?? null, date: toISODate(pay.date) }, tx);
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
    await audit(u, "contract.payoff", "contract", c.id, { number: c.number, client: c.client.fullName, paid: toPay, discount }, tx);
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

async function replaceSchedule(u: CurrentUser, c: { id: string; number: number }, items: MovableItem[], details: Record<string, string | number>) {
  await prisma.$transaction(async (tx) => {
    await tx.scheduleItem.deleteMany({ where: { contractId: c.id } });
    await tx.scheduleItem.createMany({ data: items.map((m, i) => ({ contractId: c.id, index: i + 1, dueDate: m.dueDate, amount: m.amount })) });
    await recalcContract(tx, c.id);
    await audit(u, "contract.update", "contract", c.id, { number: c.number, ...details }, tx);
  });
}

/** Отсрочить весь неоплаченный остаток графика (без доплат). */
export async function postponeSchedule(u: CurrentUser, contractId: string, by: { months?: number; days?: number }) {
  const c = await getActiveContract(u, contractId);
  const items = [...c.schedule].sort((a, b) => a.index - b.index);
  await replaceSchedule(u, c, shiftUnpaid(items, by), { postpone: by.months ? by.months + " мес." : by.days + " дн." });
}

/** Сменить день оплаты будущих платежей. */
export async function changePayDay(u: CurrentUser, contractId: string, day: number) {
  const c = await getActiveContract(u, contractId);
  const items = [...c.schedule].sort((a, b) => a.index - b.index);
  await replaceSchedule(u, c, setPayDay(items, day, todayDate()), { payDay: day });
}

/** Простить остаток долга (добровольная уступка продавца, только владелец). Договор закрывается без оплаты. */
export async function forgiveRest(u: CurrentUser, contractId: string, date: Date, reason: string | null) {
  if (u.role !== "OWNER") throw new Error("Простить долг может только владелец");
  const c = await getActiveContract(u, contractId);
  const remaining = overdueInfo(c.schedule, todayDate()).remaining;
  if (remaining <= 0) throw new Error("Долга нет");
  await prisma.$transaction(async (tx) => {
    await tx.contract.update({ where: { id: c.id }, data: { payoffDiscount: remaining, closedAt: date, notes: [c.notes, "Остаток прощён" + (reason ? ": " + reason : "")].filter(Boolean).join("\n") } });
    await recalcContract(tx, c.id);
    await audit(u, "contract.payoff", "contract", c.id, { number: c.number, client: c.client.fullName, forgiven: remaining, reason }, tx);
  });
}
