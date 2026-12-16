"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, percent, date } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { getPlan, assertLimit } from "@/lib/plans";

export async function createInvestor(fd: FormData) {
  return act("/investors", async (u) => {
    const n = await prisma.investor.count({ where: { orgId: u.orgId } });
    assertLimit(n, getPlan(u.org.plan).investors, "инвесторов");
    const share = percent(fd, "share");
    if (share < 0 || share > 10000) throw new Error("Доля — от 0 до 100%");
    const i = await prisma.investor.create({ data: { orgId: u.orgId, name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, profitShareBp: share, notes: opt(fd, "notes") } });
    await audit(u, "investor.create", "investor", i.id, { name: i.name });
    return "/investors/" + i.id;
  }, { roles: ["OWNER"], ok: "Инвестор добавлен" });
}

export async function updateInvestor(id: string, fd: FormData) {
  return act("/investors/" + id, async (u) => {
    const i = await prisma.investor.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const share = percent(fd, "share");
    if (share < 0 || share > 10000) throw new Error("Доля — от 0 до 100%");
    await prisma.investor.update({ where: { id: i.id }, data: { name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, profitShareBp: share, notes: opt(fd, "notes") } });
    await audit(u, "investor.create", "investor", i.id, { updated: true });
  }, { roles: ["OWNER"] });
}

export async function investorTx(id: string, fd: FormData) {
  return act("/investors/" + id, async (u) => {
    const i = await prisma.investor.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const b = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId } });
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    const kind = str(fd, "kind") === "OUT" ? "INVESTOR_OUT" : "INVESTOR_IN";
    const t = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, investorId: i.id, type: kind, amount: kind === "INVESTOR_OUT" ? -amount : amount, date: date(fd, "date"), note: opt(fd, "note") ?? (kind === "INVESTOR_IN" ? "Вклад: " : "Выплата: ") + i.name, userId: u.id } });
    await audit(u, "investor.tx", "investor", i.id, { type: kind, amount, tx: t.id });
  }, { roles: ["OWNER"], ok: "Записано" });
}

export async function deleteInvestorTx(id: string, txId: string) {
  return act("/investors/" + id, async (u) => {
    const t = await prisma.cashTransaction.findFirstOrThrow({ where: { id: txId, orgId: u.orgId, investorId: id, type: { in: ["INVESTOR_IN", "INVESTOR_OUT"] } } });
    await prisma.cashTransaction.delete({ where: { id: t.id } });
    await audit(u, "investor.tx", "investor", id, { deleted: t.id, amount: t.amount });
  }, { roles: ["OWNER"], ok: "Удалено" });
}
