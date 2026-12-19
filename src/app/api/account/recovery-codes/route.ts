import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { generateRecoveryCodes, hashRecoveryToken } from "@/lib/passwordRecovery";

export const dynamic = "force-dynamic";

export async function POST() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const codes = generateRecoveryCodes(6);
  const hashes = codes.map((c) => hashRecoveryToken(c));

  await prisma.user.update({
    where: { id: u.id },
    data: { recoveryCodeHashes: hashes },
  });
  await audit(u, "user.recovery_codes_generated", "user", u.id, { count: codes.length });

  return NextResponse.json({ codes, count: codes.length });
}
