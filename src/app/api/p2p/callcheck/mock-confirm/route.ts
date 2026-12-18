import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isSmsRuConfigured } from "@/lib/smsru";

export async function POST(req: Request) {
  if (isSmsRuConfigured()) {
    return NextResponse.json(
      { error: "Тестовое подтверждение отключено: настроен реальный SMS.RU Callcheck" },
      { status: 403 },
    );
  }
  const body = (await req.json()) as { verificationId?: string };
  const id = body.verificationId?.trim();
  if (!id) return NextResponse.json({ error: "Не указан verificationId" }, { status: 400 });

  const v = await prisma.phoneVerification.findUnique({ where: { id } });
  if (!v || !v.isMock) {
    return NextResponse.json({ error: "Тестовая проверка не найдена" }, { status: 404 });
  }
  if (v.expiresAt < new Date()) {
    return NextResponse.json({ error: "Время проверки истекло, запросите заново" }, { status: 410 });
  }
  await prisma.phoneVerification.update({
    where: { id: v.id },
    data: { status: "VERIFIED", verifiedAt: new Date() },
  });
  return NextResponse.json({ status: "VERIFIED", phone: v.phone });
}
