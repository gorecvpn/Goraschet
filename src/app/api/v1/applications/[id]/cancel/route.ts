import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authApi, apiError, ApiError, serializeApplication } from "@/lib/api";
import { setApplicationStatus } from "@/lib/applications";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { key, org } = await authApi(req, "applications:write");
    const { id } = await ctx.params;
    const a = await prisma.application.findFirst({ where: { id, apiKeyId: key.id } });
    if (!a) throw new ApiError(404, "not_found", "Заявка не найдена");
    if (!["NEW", "IN_REVIEW", "NEEDS_INFO"].includes(a.status)) throw new ApiError(409, "application_closed", "Решение уже принято или заявка закрыта");
    let note: string | null = null;
    try { const b = (await req.json()) as { note?: string }; note = b?.note?.slice(0, 500) ?? null; } catch {}
    await setApplicationStatus(org.id, a.id, "CANCELLED", "cancelled_by_partner");
    if (note) await prisma.application.update({ where: { id: a.id }, data: { note: [a.note, "Отзыв: " + note].filter(Boolean).join("\n") } });
    const fresh = await prisma.application.findUniqueOrThrow({ where: { id: a.id }, include: { contract: { select: { id: true, number: true } } } });
    return NextResponse.json(serializeApplication(fresh));
  } catch (e) {
    return apiError(e);
  }
}
