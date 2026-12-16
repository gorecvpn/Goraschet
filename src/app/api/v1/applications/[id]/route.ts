import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { authApi, apiError, ApiError, serializeApplication } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const { key } = await authApi(req, "applications:read");
    const { id } = await ctx.params;
    const a = await prisma.application.findFirst({ where: { id, apiKeyId: key.id }, include: { contract: { select: { id: true, number: true } } } });
    if (!a) throw new ApiError(404, "not_found", "Заявка не найдена");
    return NextResponse.json(serializeApplication(a));
  } catch (e) {
    return apiError(e);
  }
}
