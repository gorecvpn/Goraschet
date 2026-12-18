"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth";
import { str, opt, money, bool } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { assertOptionalLimit, getPlanLimits } from "@/lib/billing";
import type { Role } from "@prisma/client";

const role = (v: string | null): Role => (v === "OWNER" || v === "CASHIER" || v === "COLLECTOR" ? v : "MANAGER");

export async function createUser(fd: FormData) {
  return act("/staff", async (u) => {
    const n = await prisma.user.count({ where: { orgId: u.orgId, active: true, role: { not: "OWNER" } } });
    const r = role(opt(fd, "role"));
    if (r !== "OWNER") assertOptionalLimit(n, (await getPlanLimits(u.org.plan)).maxUsers, "сотрудников");
    const email = str(fd, "email").toLowerCase();
    const pw = str(fd, "password");
    if (pw.length < 8) throw new Error("Пароль — не короче 8 символов");
    const x = await prisma.user.create({ data: { orgId: u.orgId, name: str(fd, "name"), email, phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, role: r, passwordHash: await hashPassword(pw), seeAllClients: bool(fd, "seeAllClients"), canDelete: bool(fd, "canDelete"), monthlySalary: money(fd, "monthlySalary") } });
    await audit(u, "user.create", "user", x.id, { email, role: r });
  }, { roles: ["OWNER"], ok: "Сотрудник добавлен" });
}

export async function updateUser(id: string, fd: FormData) {
  return act("/staff", async (u) => {
    const x = await prisma.user.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const r = role(opt(fd, "role"));
    const active = bool(fd, "active");
    if (x.id === u.id && (r !== "OWNER" || !active)) throw new Error("Нельзя снять с себя права владельца или отключить себя");
    if (active && !x.active && r !== "OWNER") {
      const n = await prisma.user.count({ where: { orgId: u.orgId, active: true, role: { not: "OWNER" } } });
      assertOptionalLimit(n, (await getPlanLimits(u.org.plan)).maxUsers, "сотрудников");
    }
    const pw = opt(fd, "password");
    if (pw && pw.length < 8) throw new Error("Пароль — не короче 8 символов");
    await prisma.user.update({
      where: { id: x.id },
      data: { name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, role: r, active, seeAllClients: bool(fd, "seeAllClients"), canDelete: bool(fd, "canDelete"), monthlySalary: money(fd, "monthlySalary"), ...(pw ? { passwordHash: await hashPassword(pw) } : {}) },
    });
    if ((!active || pw) && x.id !== u.id) await prisma.session.deleteMany({ where: { userId: x.id } });
    await audit(u, "user.update", "user", x.id, { role: r, active, passwordChanged: !!pw });
  }, { roles: ["OWNER"] });
}
