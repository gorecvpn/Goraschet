"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, int, date } from "@/lib/form";
import { parseDate } from "@/lib/dates";

export async function accrueMonth(fd: FormData) {
  const month = str(fd, "month");
  return act("/salary?month=" + month, async (u) => {
    const period = parseDate(month + "-01");
    const workDays = int(fd, "workDays", 0);
    const users = await prisma.user.findMany({ where: { orgId: u.orgId, active: true, monthlySalary: { gt: 0 } } });
    let n = 0;
    for (const x of users) {
      const exists = await prisma.salaryAccrual.findFirst({ where: { orgId: u.orgId, userId: x.id, period, type: "SALARY" } });
      if (exists) continue;
      const days = workDays > 0 ? int(fd, "days_" + x.id, workDays) : null;
      const amount = days != null && workDays > 0 ? Math.round((x.monthlySalary * days) / workDays) : x.monthlySalary;
      await prisma.salaryAccrual.create({ data: { orgId: u.orgId, userId: x.id, type: "SALARY", period, daysWorked: days, amount } });
      n++;
    }
    await audit(u, "settings.update", "salary", null, { month, accrued: n });
  }, { roles: ["OWNER"], ok: "Оклады начислены" });
}

export async function addBonus(fd: FormData) {
  const month = str(fd, "month");
  return act("/salary?month=" + month, async (u) => {
    const userId = str(fd, "userId");
    await prisma.user.findFirstOrThrow({ where: { id: userId, orgId: u.orgId } });
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    await prisma.salaryAccrual.create({ data: { orgId: u.orgId, userId, type: opt(fd, "type") === "SALARY" ? "SALARY" : "BONUS", period: parseDate(month + "-01"), amount, note: opt(fd, "note") } });
  }, { roles: ["OWNER"], ok: "Начислено" });
}

export async function paySalary(id: string, fd: FormData) {
  return act("/salary?month=" + str(fd, "month"), async (u) => {
    const a = await prisma.salaryAccrual.findFirstOrThrow({ where: { id, orgId: u.orgId }, include: { user: true } });
    if (a.paidTxId) throw new Error("Уже выплачено");
    if (!a.approvedAt) throw new Error("Сначала утвердите начисление");
    const box = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId } });
    const d = date(fd, "date");
    const tx = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: box.id, type: "EXPENSE", category: "Зарплата", amount: -a.amount, date: d, note: (a.type === "BONUS" ? "Премия: " : "Зарплата: ") + a.user.name, userId: u.id } });
    await prisma.salaryAccrual.update({ where: { id: a.id }, data: { paidTxId: tx.id, paidAt: new Date() } });
    await audit(u, "cash.expense", "salary", a.id, { amount: a.amount, user: a.user.name });
  }, { roles: ["OWNER"], ok: "Выплачено из кассы" });
}

export async function deleteAccrual(id: string, month: string) {
  return act("/salary?month=" + month, async (u) => {
    const a = await prisma.salaryAccrual.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    if (a.paidTxId) throw new Error("Начисление уже выплачено — сначала удалите расход в кассе");
    await prisma.salaryAccrual.delete({ where: { id: a.id } });
  }, { roles: ["OWNER"], ok: "Удалено" });
}

/** Утвердить начисление (или все черновики месяца). Выплатить можно только утверждённое. */
export async function approveAccruals(id: string | null, fd: FormData) {
  const month = str(fd, "month");
  return act("/salary?month=" + month, async (u) => {
    const period = parseDate(month + "-01");
    const where = id ? { id, orgId: u.orgId, approvedAt: null } : { orgId: u.orgId, period, approvedAt: null };
    const n = await prisma.salaryAccrual.updateMany({ where, data: { approvedAt: new Date() } });
    await audit(u, "salary.approve", "salary", id, { month, count: n.count });
  }, { roles: ["OWNER"], ok: "Утверждено" });
}

/** Вернуть утверждённое, но не выплаченное начисление в черновики. */
export async function unapproveAccrual(id: string, month: string) {
  return act("/salary?month=" + month, async (u) => {
    const a = await prisma.salaryAccrual.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    if (a.paidTxId) throw new Error("Уже выплачено");
    await prisma.salaryAccrual.update({ where: { id: a.id }, data: { approvedAt: null } });
  }, { roles: ["OWNER"], ok: "Возвращено в черновики" });
}

/** Выплатить все утверждённые начисления месяца из одной кассы. */
export async function payAllApproved(fd: FormData) {
  const month = str(fd, "month");
  return act("/salary?month=" + month, async (u) => {
    const period = parseDate(month + "-01");
    const box = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId } });
    const d = date(fd, "date");
    const list = await prisma.salaryAccrual.findMany({ where: { orgId: u.orgId, period, approvedAt: { not: null }, paidTxId: null }, include: { user: true } });
    if (!list.length) throw new Error("Нет утверждённых начислений к выплате");
    await prisma.$transaction(async (tx) => {
      for (const a of list) {
        const t = await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: box.id, type: "EXPENSE", category: "Зарплата", amount: -a.amount, date: d, note: (a.type === "BONUS" ? "Премия: " : "Зарплата: ") + a.user.name, userId: u.id } });
        await tx.salaryAccrual.update({ where: { id: a.id }, data: { paidTxId: t.id, paidAt: new Date() } });
      }
      await audit(u, "cash.expense", "salary", null, { month, paid: list.length, total: list.reduce((s, a) => s + a.amount, 0) }, tx);
    });
  }, { roles: ["OWNER"], ok: "Зарплата выплачена" });
}
