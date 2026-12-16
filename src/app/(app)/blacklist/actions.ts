"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { opt, str, optMoney, bool } from "@/lib/form";
import { normalizePhone, normalizePassport } from "@/lib/normalize";

export async function enableBlacklist(fd: FormData) {
  return act("/blacklist", async (u) => {
    if (!bool(fd, "consent")) throw new Error("Подтвердите обязательство получать согласие клиентов");
    await prisma.organization.update({ where: { id: u.orgId }, data: { blacklistEnabled: true } });
    await audit(u, "settings.update", "organization", u.orgId, { blacklistEnabled: true });
  }, { roles: ["OWNER"], ok: "Общий чёрный список подключён" });
}

export async function disableBlacklist() {
  return act("/settings", async (u) => {
    await prisma.organization.update({ where: { id: u.orgId }, data: { blacklistEnabled: false } });
    await audit(u, "settings.update", "organization", u.orgId, { blacklistEnabled: false });
  }, { roles: ["OWNER"], ok: "Отключено" });
}

export async function addToBlacklist(fd: FormData) {
  return act("/blacklist", async (u) => {
    if (!u.org.blacklistEnabled) throw new Error("Сначала подключите общий чёрный список");
    if (!bool(fd, "consent")) throw new Error("Нужно согласие клиента на передачу данных");
    const phone = opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null;
    const passport = opt(fd, "passport") ? normalizePassport(opt(fd, "passport")) : null;
    if (!phone && !passport) throw new Error("Укажите телефон или паспорт");
    const e = await prisma.blacklistEntry.create({ data: { orgId: u.orgId, fullName: opt(fd, "fullName"), phone, passport, reason: str(fd, "reason"), amountDue: optMoney(fd, "amountDue"), consent: true } });
    await audit(u, "blacklist.add", "blacklist", e.id, { phone, passport });
  }, { roles: ["OWNER", "MANAGER"], ok: "Добавлено в общий чёрный список" });
}

export async function removeFromBlacklist(id: string) {
  return act("/blacklist", async (u) => {
    const e = await prisma.blacklistEntry.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    await prisma.blacklistEntry.delete({ where: { id: e.id } });
    await audit(u, "blacklist.remove", "blacklist", e.id, { phone: e.phone });
  }, { roles: ["OWNER", "MANAGER"], ok: "Запись удалена" });
}
