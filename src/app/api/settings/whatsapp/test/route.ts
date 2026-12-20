import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { sendEvolutionText } from "@/lib/evolutionApi";

export const dynamic = "force-dynamic";

const TEST_MESSAGE =
  "Тестовое сообщение от ГораСчёт: ваш WhatsApp успешно подключён для напоминаний клиентам.";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as { phone?: unknown } | null;
  const phone = typeof body?.phone === "string" ? body.phone.trim() : "";
  if (!phone) {
    return NextResponse.json({ error: "Укажите номер телефона для тестового сообщения" }, { status: 400 });
  }

  const res = await sendEvolutionText(u.orgId, phone, TEST_MESSAGE);
  if (!res.ok) {
    return NextResponse.json({ error: res.error ?? "Не удалось отправить сообщение" }, { status: 400 });
  }

  return NextResponse.json({ ok: true });
}
