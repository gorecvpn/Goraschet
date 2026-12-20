import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { connectEvolutionInstance } from "@/lib/evolutionApi";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const body = (await req.json().catch(() => ({}))) as { phoneNumber?: unknown } | null;
  const phoneNumber = typeof body?.phoneNumber === "string" ? body.phoneNumber.trim() : undefined;

  const res = await connectEvolutionInstance(u.orgId, phoneNumber);
  if (!res.ok) {
    return NextResponse.json({ error: res.error ?? "Ошибка подключения WhatsApp" }, { status: 400 });
  }

  await audit(u, "settings.update", "organization", u.orgId, {
    section: "whatsapp_evolution_connect",
    mode: phoneNumber ? "pairing_code" : "qr",
    connected: Boolean(res.connected),
  });

  return NextResponse.json(res);
}
