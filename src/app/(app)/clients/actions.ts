"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, optDate, optMoney } from "@/lib/form";
import { normalizePhone, normalizePassport } from "@/lib/normalize";
import { clientScope, canDelete } from "@/lib/access";

function clientData(fd: FormData) {
  const phone = normalizePhone(str(fd, "phone"));
  if (phone.length < 10) throw new Error("Неверный телефон");
  return {
    fullName: str(fd, "fullName"),
    phone,
    phone2: opt(fd, "phone2") ? normalizePhone(opt(fd, "phone2")) : null,
    email: opt(fd, "email"),
    telegramChatId: opt(fd, "telegramChatId"),
    telegramUsername: opt(fd, "telegramUsername"),
    whatsappPhone: opt(fd, "whatsappPhone") ? normalizePhone(opt(fd, "whatsappPhone")) : null,
    passport: opt(fd, "passport") ? normalizePassport(opt(fd, "passport")) : null,
    passportIssued: opt(fd, "passportIssued"),
    passportIssuedAt: optDate(fd, "passportIssuedAt"),
    birthDate: optDate(fd, "birthDate"),
    address: opt(fd, "address"),
    workplace: opt(fd, "workplace"),
    monthlyIncome: optMoney(fd, "monthlyIncome"),
    guarantor: opt(fd, "guarantor"),
    notes: opt(fd, "notes"),
  };
}

export async function createClient(fd: FormData) {
  const next = opt(fd, "next");
  return act("/clients/new", async (u) => {
    const data = clientData(fd);
    const managerId = opt(fd, "managerId") ?? (u.role === "MANAGER" ? u.id : null);
    if (managerId && !(await prisma.user.findFirst({ where: { id: managerId, orgId: u.orgId } }))) throw new Error("Менеджер недоступен");
    const c = await prisma.client.create({ data: { ...data, orgId: u.orgId, managerId } });
    await audit(u, "client.create", "client", c.id, { fullName: c.fullName });
    return next === "contract" ? "/contracts/new?clientId=" + c.id : "/clients/" + c.id;
  }, { roles: ["OWNER", "MANAGER"], ok: "Клиент добавлен" });
}

export async function updateClient(id: string, fd: FormData) {
  return act("/clients/" + id, async (u) => {
    const c = await prisma.client.findFirstOrThrow({ where: { id, ...clientScope(u) } });
    const data = clientData(fd);
    const managerId = u.role === "OWNER" ? opt(fd, "managerId") : c.managerId;
    if (managerId && managerId !== c.managerId && !(await prisma.user.findFirst({ where: { id: managerId, orgId: u.orgId } }))) throw new Error("Менеджер недоступен");
    await prisma.client.update({ where: { id: c.id }, data: { ...data, managerId } });
    await audit(u, "client.update", "client", c.id, { fullName: data.fullName });
  }, { roles: ["OWNER", "MANAGER"] });
}

export async function deleteClient(id: string) {
  return act("/clients/" + id, async (u) => {
    if (!canDelete(u)) throw new Error("Нет права удалять");
    const c = await prisma.client.findFirstOrThrow({ where: { id, ...clientScope(u) }, include: { _count: { select: { contracts: true } } } });
    if (c._count.contracts > 0) throw new Error("У клиента есть договоры — сначала удалите или отмените их");
    await prisma.client.delete({ where: { id: c.id } });
    await audit(u, "client.delete", "client", c.id, { fullName: c.fullName });
    return "/clients";
  }, { ok: "Клиент удалён" });
}

/** Убрать клиента из чёрного списка своей компании (записи, совпадающие по телефону или паспорту). */
export async function removeClientFromBlacklist(id: string) {
  return act("/clients", async (u) => {
    const c = await prisma.client.findFirstOrThrow({ where: { id, ...clientScope(u) } });
    const or = [] as { phone?: string; passport?: string }[];
    const p = normalizePhone(c.phone);
    const pass = normalizePassport(c.passport);
    if (p.length >= 10) or.push({ phone: p });
    if (pass.length >= 6) or.push({ passport: pass });
    if (!or.length) throw new Error("У клиента нет телефона или паспорта для поиска в чёрном списке");
    const r = await prisma.blacklistEntry.deleteMany({ where: { orgId: u.orgId, OR: or } });
    if (!r.count) throw new Error("Запись в чёрном списке не найдена");
    await audit(u, "blacklist.remove", "client", c.id, { phone: c.phone, removed: r.count });
  }, { roles: ["OWNER", "MANAGER"], ok: "Клиент убран из чёрного списка" });
}
