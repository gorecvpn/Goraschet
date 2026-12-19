"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { createSession, hashPassword } from "@/lib/auth";
import { normalizePhone } from "@/lib/normalize";

export async function acceptStaffInvite(token: string, fd: FormData) {
  const name = (fd.get("name") ?? "").toString().trim();
  const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const rawPhone = (fd.get("phone") ?? "").toString().trim();
  const password = (fd.get("password") ?? "").toString();

  const fail = (msg: string): never => {
    redirect(`/invite/${encodeURIComponent(token)}?err=${encodeURIComponent(msg)}`);
  };

  if (!name || name.length < 2) fail("Укажите ваше имя");
  if (!email || !email.includes("@")) fail("Укажите корректный e-mail");
  if (password.length < 8) fail("Пароль должен быть не короче 8 символов");

  const invite = await prisma.staffInvite.findUnique({ where: { token } });
  const now = new Date();
  if (!invite || invite.usedAt || invite.revokedAt || invite.expiresAt < now) {
    fail("Ссылка-приглашение недействительна или истекла");
  }

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) fail("Пользователь с таким e-mail уже зарегистрирован");

  const passwordHash = await hashPassword(password);
  const phone = rawPhone ? normalizePhone(rawPhone) : null;

  const user = await prisma.$transaction(async (tx) => {
    const fresh = await tx.staffInvite.findUnique({ where: { id: invite!.id } });
    if (!fresh || fresh.usedAt || fresh.revokedAt || fresh.expiresAt < new Date()) {
      throw new Error("Приглашение уже использовано или истекло");
    }
    const created = await tx.user.create({
      data: {
        orgId: fresh.orgId,
        name,
        email,
        phone,
        passwordHash,
        role: fresh.role,
        seeAllClients: fresh.seeAllClients,
        canDelete: fresh.canDelete,
        monthlySalary: fresh.monthlySalary,
      },
    });
    await tx.staffInvite.update({
      where: { id: fresh.id },
      data: { usedAt: new Date(), usedById: created.id },
    });
    await tx.auditLog.create({
      data: {
        orgId: fresh.orgId,
        userId: created.id,
        action: "staff_invite.accepted",
        entity: "user",
        entityId: created.id,
        details: { inviteId: fresh.id, role: fresh.role, email },
      },
    });
    return created;
  });

  await createSession(user.id);
  redirect("/dashboard?ok=" + encodeURIComponent("Добро пожаловать в команду!"));
}
