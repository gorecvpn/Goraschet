import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { hashPassword, loginFailed, loginOk, loginThrottle } from "@/lib/auth";
import { normalizePhone } from "@/lib/normalize";
import {
  MAX_RESET_ATTEMPTS,
  hashRecoveryToken,
  normalizeRecoveryCode,
} from "@/lib/passwordRecovery";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    identifier?: unknown;
    code?: unknown;
    newPassword?: unknown;
  } | null;

  const identifier = typeof body?.identifier === "string" ? body.identifier.trim() : "";
  const rawCode = typeof body?.code === "string" ? body.code.trim() : "";
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";

  if (!identifier || !rawCode) {
    return NextResponse.json({ error: "Укажите логин и код восстановления" }, { status: 400 });
  }
  if (newPassword.length < 8) {
    return NextResponse.json({ error: "Новый пароль должен быть не короче 8 символов" }, { status: 400 });
  }

  const throttleKey = "reset-confirm:" + identifier.toLowerCase();
  if (loginThrottle(throttleKey)) {
    return NextResponse.json(
      { error: "Слишком много неудачных попыток. Подождите 15 минут." },
      { status: 429 },
    );
  }

  const user = identifier.includes("@")
    ? await prisma.user.findFirst({ where: { email: identifier.toLowerCase(), active: true } })
    : await prisma.user.findFirst({ where: { phone: normalizePhone(identifier), active: true } });

  if (!user) {
    loginFailed(throttleKey);
    return NextResponse.json({ error: "Неверный логин или код восстановления" }, { status: 400 });
  }

  const normalized = normalizeRecoveryCode(rawCode);
  const candidateHash = hashRecoveryToken(normalized);
  const now = new Date();

  const matchesTelegramCode =
    Boolean(user.resetCodeHash) &&
    user.resetCodeAttempts < MAX_RESET_ATTEMPTS &&
    Boolean(user.resetCodeExpiresAt && user.resetCodeExpiresAt > now) &&
    user.resetCodeHash === candidateHash;

  const recoveryIndex = user.recoveryCodeHashes.indexOf(candidateHash);
  const matchesRecoveryCode = recoveryIndex !== -1;

  if (!matchesTelegramCode && !matchesRecoveryCode) {
    loginFailed(throttleKey);
    if (user.resetCodeHash) {
      await prisma.user.update({
        where: { id: user.id },
        data: { resetCodeAttempts: { increment: 1 } },
      });
    }
    return NextResponse.json(
      { error: "Неверный или просроченный код восстановления" },
      { status: 400 },
    );
  }

  const nextRecoveryHashes = matchesRecoveryCode
    ? user.recoveryCodeHashes.filter((_, idx) => idx !== recoveryIndex)
    : user.recoveryCodeHashes;

  const passwordHash = await hashPassword(newPassword);

  await prisma.$transaction([
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        recoveryCodeHashes: nextRecoveryHashes,
        resetCodeHash: null,
        resetCodeExpiresAt: null,
        resetCodeAttempts: 0,
      },
    }),
    prisma.session.deleteMany({ where: { userId: user.id } }),
    prisma.auditLog.create({
      data: {
        orgId: user.orgId,
        userId: user.id,
        action: "user.password_reset",
        entity: "user",
        entityId: user.id,
        details: { method: matchesTelegramCode ? "telegram" : "recovery_code" },
      },
    }),
  ]);

  loginOk(throttleKey);
  return NextResponse.json({ ok: true });
}
