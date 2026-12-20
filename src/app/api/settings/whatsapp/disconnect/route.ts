import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { disconnectEvolutionInstance } from "@/lib/evolutionApi";

export const dynamic = "force-dynamic";

export async function POST() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const res = await disconnectEvolutionInstance(u.orgId);
  if (!res.ok) {
    return NextResponse.json({ error: res.error ?? "Ошибка отключения WhatsApp" }, { status: 400 });
  }

  await audit(u, "settings.update", "organization", u.orgId, {
    section: "whatsapp_evolution_disconnect",
  });

  return NextResponse.json({ ok: true });
}
