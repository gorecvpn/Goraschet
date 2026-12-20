import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getEvolutionInstanceStatus } from "@/lib/evolutionApi";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const status = await getEvolutionInstanceStatus(u.orgId);
  return NextResponse.json(status);
}
