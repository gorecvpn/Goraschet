"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, date } from "@/lib/form";
import { cashboxScope } from "@/lib/access";
import { randomBytes } from "crypto";

async function box(u: Parameters<typeof cashboxScope>[0], id: string) {
  const b = await prisma.cashbox.findFirst({ where: { id, ...cashboxScope(u) } });
  if (!b) throw new Error("Касса недоступна");
  return b;
}

export async function createCashbox(fd: FormData) {
  return act("/cashboxes", async (u) => {
    const responsibleUserId = opt(fd, "responsibleUserId");
    if (responsibleUserId && !(await prisma.user.findFirst({ where: { id: responsibleUserId, orgId: u.orgId } }))) throw new Error("Сотрудник недоступен");
    const b = await prisma.cashbox.create({ data: { orgId: u.orgId, name: str(fd, "name"), responsibleUserId } });
    await audit(u, "cashbox.create", "cashbox", b.id, { name: b.name });
  }, { roles: ["OWNER"], ok: "Касса создана" });
}

export async function updateCashbox(id: string, fd: FormData) {
  return act("/cashboxes/" + id, async (u) => {
    const b = await prisma.cashbox.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const responsibleUserId = opt(fd, "responsibleUserId");
    if (responsibleUserId && !(await prisma.user.findFirst({ where: { id: responsibleUserId, orgId: u.orgId } }))) throw new Error("Сотрудник недоступен");
    await prisma.cashbox.update({ where: { id: b.id }, data: { name: str(fd, "name"), responsibleUserId, archived: fd.get("archived") === "on" } });
    await audit(u, "cashbox.update", "cashbox", b.id, { name: str(fd, "name") });
  }, { roles: ["OWNER"] });
}

export async function addExpense(fd: FormData) {
  return act(opt(fd, "back") ?? "/cashboxes", async (u) => {
    const b = await box(u, str(fd, "cashboxId"));
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    const category = opt(fd, "category");
    const t = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, type: "EXPENSE", amount: -amount, date: date(fd, "date"), category, note: opt(fd, "note"), userId: u.id } });
    await audit(u, "cash.expense", "cash", t.id, { cashbox: b.name, amount, category });
  }, { ok: "Расход записан" });
}

export async function addDepositWithdrawal(fd: FormData) {
  return act("/cashboxes", async (u) => {
    const b = await box(u, str(fd, "cashboxId"));
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    const kind = str(fd, "kind");
    const type = kind === "WITHDRAWAL" ? "WITHDRAWAL" : kind === "CORRECTION" ? "CORRECTION" : "DEPOSIT";
    const sign = kind === "WITHDRAWAL" || (kind === "CORRECTION" && opt(fd, "sign") === "-") ? -1 : 1;
    const t = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, type, amount: sign * amount, date: date(fd, "date"), note: opt(fd, "note"), userId: u.id } });
    await audit(u, type === "WITHDRAWAL" ? "cash.withdrawal" : "cash.deposit", "cash", t.id, { cashbox: b.name, amount: sign * amount, type });
  }, { roles: ["OWNER"], ok: "Записано" });
}

export async function transfer(fd: FormData) {
  return act("/cashboxes", async (u) => {
    const from = await box(u, str(fd, "fromId"));
    const to = await prisma.cashbox.findFirst({ where: { id: str(fd, "toId"), orgId: u.orgId, archived: false } });
    if (!to) throw new Error("Касса получателя не найдена");
    if (from.id === to.id) throw new Error("Выберите разные кассы");
    const amount = money(fd, "amount");
    if (amount <= 0) throw new Error("Сумма должна быть больше нуля");
    const d = date(fd, "date");
    const transferId = randomBytes(8).toString("hex");
    const note = opt(fd, "note");
    await prisma.$transaction([
      prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: from.id, type: "TRANSFER_OUT", amount: -amount, date: d, transferId, note: note ?? "Перевод в «" + to.name + "»", userId: u.id } }),
      prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: to.id, type: "TRANSFER_IN", amount, date: d, transferId, note: note ?? "Перевод из «" + from.name + "»", userId: u.id } }),
    ]);
    await audit(u, "cash.transfer", "cash", transferId, { from: from.name, to: to.name, amount });
  }, { ok: "Перевод выполнен" });
}

export async function deleteCashTx(id: string, back: string) {
  return act(back, async (u) => {
    const t = await prisma.cashTransaction.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    if (t.paymentId) throw new Error("Это оплата по договору — удалите её в карточке договора");
    if (t.type === "INVESTOR_IN" || t.type === "INVESTOR_OUT") throw new Error("Операция инвестора — удалите её в карточке инвестора");
    if (t.transferId) await prisma.cashTransaction.deleteMany({ where: { orgId: u.orgId, transferId: t.transferId } });
    else await prisma.cashTransaction.delete({ where: { id: t.id } });
    if (t.type === "EXPENSE") await prisma.salaryAccrual.updateMany({ where: { orgId: u.orgId, paidTxId: t.id }, data: { paidTxId: null, paidAt: null } });
    await audit(u, "cash.expense", "cash", t.id, { deleted: true, amount: t.amount, type: t.type });
  }, { roles: ["OWNER"], ok: "Операция удалена" });
}

export async function saveCategories(fd: FormData) {
  return act("/cashboxes", async (u) => {
    const names = (opt(fd, "categories") ?? "").split("\n").map((s) => s.trim()).filter(Boolean);
    await prisma.$transaction([
      prisma.expenseCategory.deleteMany({ where: { orgId: u.orgId, name: { notIn: names } } }),
      ...names.map((name) => prisma.expenseCategory.upsert({ where: { orgId_name: { orgId: u.orgId, name } }, update: {}, create: { orgId: u.orgId, name } })),
    ]);
  }, { roles: ["OWNER"], ok: "Категории сохранены" });
}
