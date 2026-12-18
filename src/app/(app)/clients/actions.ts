"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, optDate } from "@/lib/form";
import { normalizePhone, normalizePassport } from "@/lib/normalize";
import { clientScope, canDelete } from "@/lib/access";
import { assertNotBlacklisted } from "@/lib/antifraud";

function clientData(fd: FormData) {
  const phone = normalizePhone(str(fd, "phone"));
  if (phone.length < 10) throw new Error("Неверный телефон");
  return {
    fullName: str(fd, "fullName"),
    phone,
    phone2: opt(fd, "phone2") ? normalizePhone(opt(fd, "phone2")) : null,
    telegramChatId: opt(fd, "telegramChatId"),
    passport: opt(fd, "passport") ? normalizePassport(opt(fd, "passport")) : null,
    passportIssued: opt(fd, "passportIssued"),
    birthDate: optDate(fd, "birthDate"),
    address: opt(fd, "address"),
    workplace: opt(fd, "workplace"),
    guarantor: opt(fd, "guarantor"),
    notes: opt(fd, "notes"),
  };
}

export async function createClient(fd: FormData) {
  const next = opt(fd, "next");
  return act("/clients/new", async (u) => {
    const data = clientData(fd);
    await assertNotBlacklisted({ phone: data.phone, passport: data.passport }, "Клиент не может быть добавлен");
    if (data.phone2) await assertNotBlacklisted({ phone: data.phone2 }, "Клиент не может быть добавлен");
    const managerId = opt(fd, "managerId") ?? (u.role === "MANAGER" ? u.id : null);
    const c = await prisma.client.create({ data: { ...data, orgId: u.orgId, managerId } });
    await audit(u, "client.create", "client", c.id, { fullName: c.fullName });
    return next === "contract" ? "/contracts/new?clientId=" + c.id : "/clients/" + c.id;
  }, { roles: ["OWNER", "MANAGER"], ok: "Клиент добавлен" });
}

export async function updateClient(id: string, fd: FormData) {
  return act("/clients/" + id, async (u) => {
    const c = await prisma.client.findFirstOrThrow({ where: { id, ...clientScope(u) } });
    const data = clientData(fd);
    await assertNotBlacklisted({ phone: data.phone, passport: data.passport }, "Данные клиента не могут быть сохранены");
    const managerId = u.role === "OWNER" ? opt(fd, "managerId") : c.managerId;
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
