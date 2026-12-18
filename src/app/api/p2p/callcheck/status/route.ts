import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { checkSmsRuCallcheck } from "@/lib/smsru";

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id")?.trim();
  if (!id) return NextResponse.json({ error: "Не указан id проверки" }, { status: 400 });

  const v = await prisma.phoneVerification.findUnique({ where: { id } });
  if (!v) return NextResponse.json({ error: "Проверка не найдена" }, { status: 404 });

  if (v.status === "VERIFIED") {
    return NextResponse.json({ status: "VERIFIED", phone: v.phone });
  }
  if (v.status === "CONSUMED") {
    return NextResponse.json({ status: "CONSUMED", phone: v.phone });
  }
  if (v.status === "EXPIRED" || v.expiresAt < new Date()) {
    if (v.status !== "EXPIRED") {
      await prisma.phoneVerification.update({ where: { id: v.id }, data: { status: "EXPIRED" } });
    }
    return NextResponse.json({ status: "EXPIRED" });
  }

  if (v.isMock) {
    return NextResponse.json({ status: "PENDING", isMock: true });
  }

  const next = await checkSmsRuCallcheck(v.checkId, false);
  if (next === "VERIFIED") {
    await prisma.phoneVerification.update({
      where: { id: v.id },
      data: { status: "VERIFIED", verifiedAt: new Date() },
    });
    return NextResponse.json({ status: "VERIFIED", phone: v.phone });
  }
  if (next === "EXPIRED") {
    await prisma.phoneVerification.update({ where: { id: v.id }, data: { status: "EXPIRED" } });
    return NextResponse.json({ status: "EXPIRED" });
  }
  return NextResponse.json({ status: "PENDING" });
}
