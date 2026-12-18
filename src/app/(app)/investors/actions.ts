"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, percent, date, bool } from "@/lib/form";
import { formatRub } from "@/lib/money";
import { loadInvestorBooks } from "@/lib/funding";
import { summarizeInvestor } from "@/lib/investors";
import { normalizePhone } from "@/lib/normalize";

export async function createInvestor(fd: FormData) {
  return act("/investors", async (u) => {
    const share = opt(fd, "share") == null ? u.org.investorDefaultShareBp : percent(fd, "share");
    if (share < 0 || share > 10000) throw new Error("Доля — от 0 до 100%");
    const i = await prisma.investor.create({ data: { orgId: u.orgId, name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, profitShareBp: share, notes: opt(fd, "notes"), ...investorExtras(fd) } });
    const first = money(fd, "amount");
    if (first > 0) {
      const b = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId } });
      await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, investorId: i.id, type: "INVESTOR_IN", amount: first, date: date(fd, "date"), note: "Вклад: " + i.name, userId: u.id } });
    }
    await audit(u, "investor.create", "investor", i.id, { name: i.name });
    return "/investors/" + i.id;
  }, { roles: ["OWNER"], ok: "Инвестор добавлен" });
}

export async function updateInvestor(id: string, fd: FormData) {
  return act("/investors/" + id, async (u) => {
    const i = await prisma.investor.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const share = percent(fd, "share");
    if (share < 0 || share > 10000) throw new Error("Доля — от 0 до 100%");
    await prisma.investor.update({ where: { id: i.id }, data: { name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, profitShareBp: share, notes: opt(fd, "notes"), ...investorExtras(fd), archived: bool(fd, "archived") } });
    await audit(u, "investor.update", "investor", i.id, { share, paused: bool(fd, "paused"), archived: bool(fd, "archived") });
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

function investorExtras(fd: FormData) {
  return {
    email: opt(fd, "email"), passport: opt(fd, "passport"), address: opt(fd, "address"),
    paused: bool(fd, "paused"), autoReinvestProfit: bool(fd, "autoReinvestProfit"), autoReinvestReturns: bool(fd, "autoReinvestReturns"),
  };
}

/** Выплата из очереди «К выплате»: по умолчанию вся сумма, не больше свободного капитала инвестора. */
export async function payoutInvestor(id: string, fd: FormData) {
  return act(opt(fd, "back") ?? "/investors?tab=payout", async (u) => {
    const books = await loadInvestorBooks(u.orgId);
    const inv = books.investors.find((x) => x.id === id);
    if (!inv) throw new Error("Инвестор не найден");
    const s = summarizeInvestor(inv, books.contracts, books.txs);
    const amount = opt(fd, "amount") ? money(fd, "amount") : s.payable;
    if (amount <= 0) throw new Error("Нечего выплачивать");
    if (amount > Math.max(0, s.free)) throw new Error("Сумма больше свободных денег инвестора (" + formatRub(Math.max(0, s.free)) + "): остальное ещё работает в договорах");
    const b = await prisma.cashbox.findFirstOrThrow({ where: { id: str(fd, "cashboxId"), orgId: u.orgId, archived: false } });
    const t = await prisma.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: b.id, investorId: inv.id, type: "INVESTOR_OUT", amount: -amount, date: date(fd, "date"), note: "Выплата: " + inv.name, userId: u.id } });
    await audit(u, "investor.payout", "investor", inv.id, { amount, tx: t.id });
  }, { roles: ["OWNER"], ok: "Выплата записана" });
}

/** Режим участия инвесторов и доля по умолчанию. */
export async function saveInvestorSettings(fd: FormData) {
  return act("/investors", async (u) => {
    const share = percent(fd, "defaultShare");
    if (share < 0 || share > 10000) throw new Error("Доля — от 0 до 100%");
    const mode = opt(fd, "investorMode") === "POOL" ? "POOL" : "CONTRACT";
    await prisma.organization.update({ where: { id: u.orgId }, data: { investorMode: mode, investorDefaultShareBp: share, investorShowOverdue: bool(fd, "showOverdue") } });
    await audit(u, "settings.update", "organization", u.orgId, { investorMode: mode, investorDefaultShareBp: share });
  }, { roles: ["OWNER"] });
}

/** Сменить личную ссылку кабинета инвестора: старая ссылка сразу перестаёт работать. */
export async function rotateInvestorLink(id: string) {
  return act("/investors/" + id, async (u) => {
    const i = await prisma.investor.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    await prisma.investor.update({ where: { id: i.id }, data: { publicToken: crypto.randomUUID() } });
    await audit(u, "investor.link.rotate", "investor", i.id, { name: i.name });
  }, { roles: ["OWNER"], ok: "Ссылка кабинета инвестора обновлена" });
}
