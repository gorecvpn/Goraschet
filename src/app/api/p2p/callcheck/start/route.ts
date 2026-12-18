import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { isValidRuPhone, normalizeRuPhone } from "@/lib/p2p";
import { startSmsRuCallcheck } from "@/lib/smsru";

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { phone?: string; purpose?: string };
    const phone = normalizeRuPhone(body.phone);
    const purpose = body.purpose === "RESET_PIN" ? "RESET_PIN" : "REGISTER";

    if (!isValidRuPhone(phone)) {
      return NextResponse.json(
        { error: "Введите корректный российский номер (+7 9XX XXX-XX-XX)" },
        { status: 400 },
      );
    }

    const existing = await prisma.personAccount.findUnique({ where: { phone } });
    if (purpose === "REGISTER" && existing) {
      return NextResponse.json(
        { error: "Этот номер уже зарегистрирован. Войдите по PIN-коду или сбросьте PIN." },
        { status: 409 },
      );
    }
    if (purpose === "RESET_PIN") {
      if (!existing) {
        return NextResponse.json(
          { error: "Аккаунт с этим номером не найден. Сначала зарегистрируйтесь." },
          { status: 404 },
        );
      }
      if (existing.blockedAt) {
        return NextResponse.json(
          { error: "Аккаунт заблокирован администратором" + (existing.blockReason ? ": " + existing.blockReason : "") },
          { status: 403 },
        );
      }
    }

    const res = await startSmsRuCallcheck(phone);
    const expiresAt = new Date(Date.now() + 5 * 60 * 1000);
    const v = await prisma.phoneVerification.create({
      data: {
        phone,
        purpose,
        checkId: res.checkId,
        callPhone: res.callPhone,
        callPhonePretty: res.callPhonePretty,
        isMock: res.isMock,
        status: "PENDING",
        expiresAt,
      },
    });

    return NextResponse.json({
      verificationId: v.id,
      phone: v.phone,
      callPhone: v.callPhone,
      callPhonePretty: v.callPhonePretty,
      isMock: v.isMock,
      expiresAt: v.expiresAt.toISOString(),
    });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Ошибка запуска проверки звонком" },
      { status: 400 },
    );
  }
}
