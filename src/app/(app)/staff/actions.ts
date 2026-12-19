"use server";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { hashPassword } from "@/lib/auth";
import { str, opt, money, bool, int } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import type { Role } from "@prisma/client";

const role = (v: string | null): Role => (v === "OWNER" || v === "CASHIER" || v === "COLLECTOR" ? v : "MANAGER");

export async function createUser(fd: FormData) {
  return act("/staff", async (u) => {
    const r = role(opt(fd, "role"));
    const email = str(fd, "email").toLowerCase();
    const pw = str(fd, "password");
    if (pw.length < 8) throw new Error("Пароль — не короче 8 символов");
    const x = await prisma.user.create({
      data: {
        orgId: u.orgId,
        name: str(fd, "name"),
        email,
        phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null,
        role: r,
        passwordHash: await hashPassword(pw),
        seeAllClients: bool(fd, "seeAllClients"),
        canDelete: bool(fd, "canDelete"),
        monthlySalary: money(fd, "monthlySalary"),
      },
    });
    await audit(u, "user.create", "user", x.id, { email, role: r });
  }, { roles: ["OWNER"], ok: "Сотрудник добавлен" });
}

export async function updateUser(id: string, fd: FormData) {
  return act("/staff", async (u) => {
    const x = await prisma.user.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const r = role(opt(fd, "role"));
    const active = bool(fd, "active");
    if (x.id === u.id && (r !== "OWNER" || !active)) {
      throw new Error("Нельзя снять с себя права владельца или отключить себя");
    }
    const pw = opt(fd, "password");
    if (pw && pw.length < 8) throw new Error("Пароль — не короче 8 символов");
    await prisma.user.update({
      where: { id: x.id },
      data: {
        name: str(fd, "name"),
        phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null,
        role: r,
        active,
        seeAllClients: bool(fd, "seeAllClients"),
        canDelete: bool(fd, "canDelete"),
        monthlySalary: money(fd, "monthlySalary"),
        ...(pw ? { passwordHash: await hashPassword(pw) } : {}),
      },
    });
    if ((!active || pw) && x.id !== u.id) await prisma.session.deleteMany({ where: { userId: x.id } });
    await audit(u, "user.update", "user", x.id, { role: r, active, passwordChanged: !!pw });
  }, { roles: ["OWNER"] });
}

export async function createStaffInvite(fd: FormData) {
  return act("/staff", async (u) => {
    const r = role(opt(fd, "role"));
    const days = Math.min(30, Math.max(1, int(fd, "expiresDays", 7)));
    const token = randomBytes(24).toString("base64url");
    const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
    const inv = await prisma.staffInvite.create({
      data: {
        orgId: u.orgId,
        token,
        role: r,
        seeAllClients: bool(fd, "seeAllClients"),
        canDelete: bool(fd, "canDelete"),
        monthlySalary: money(fd, "monthlySalary"),
        note: opt(fd, "note")?.slice(0, 100) ?? null,
        createdById: u.id,
        expiresAt,
      },
    });
    await audit(u, "staff_invite.create", "staff_invite", inv.id, { role: r, days });
  }, { roles: ["OWNER"], ok: "Ссылка-приглашение создана — скопируйте её ниже" });
}

export async function revokeStaffInvite(id: string) {
  return act("/staff", async (u) => {
    const inv = await prisma.staffInvite.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    if (inv.usedAt) throw new Error("Приглашение уже использовано");
    await prisma.staffInvite.update({
      where: { id: inv.id },
      data: { revokedAt: new Date() },
    });
    await audit(u, "staff_invite.revoke", "staff_invite", inv.id, {});
  }, { roles: ["OWNER"], ok: "Приглашение отозвано" });
}
