import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser, verifyPassword } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { generateRecoveryCodes, hashRecoveryToken } from "@/lib/passwordRecovery";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  let currentPassword = "";
  try {
    const body = (await req.json()) as { currentPassword?: unknown };
    if (typeof body?.currentPassword === "string") currentPassword = body.currentPassword;
  } catch {
    // пустое или некорректное тело
  }
  if (!currentPassword) return NextResponse.json({ error: "Введите текущий пароль" }, { status: 400 });
  const user = await prisma.user.findUnique({ where: { id: u.id }, select: { passwordHash: true } });
  if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
    return NextResponse.json({ error: "Неверный текущий пароль" }, { status: 403 });
  }

  const codes = generateRecoveryCodes(6);
  const hashes = codes.map((c) => hashRecoveryToken(c));

  await prisma.user.update({
    where: { id: u.id },
    data: { recoveryCodeHashes: hashes },
  });
  await audit(u, "user.recovery_codes_generated", "user", u.id, { count: codes.length });

  return NextResponse.json({ codes, count: codes.length });
}
