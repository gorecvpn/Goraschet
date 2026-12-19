import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canManageContracts, contractScope } from "@/lib/access";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { photoId } = await ctx.params;

  const photo = await prisma.contractPhoto.findFirst({
    where: { id: photoId, orgId: u.orgId, contract: contractScope(u) },
    select: { mimeType: true, data: true },
  });
  if (!photo) return NextResponse.json({ error: "Фото не найдено" }, { status: 404 });

  return new NextResponse(Buffer.from(photo.data), {
    status: 200,
    headers: {
      "Content-Type": photo.mimeType,
      "X-Content-Type-Options": "nosniff",
      "Content-Disposition": "inline",
      "Cache-Control": "private, max-age=3600",
    },
  });
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ photoId: string }> }) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageContracts(u)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }
  const { photoId } = await ctx.params;

  const photo = await prisma.contractPhoto.findFirst({
    where: { id: photoId, orgId: u.orgId, contract: contractScope(u) },
    select: { id: true, contractId: true, category: true },
  });
  if (!photo) return NextResponse.json({ error: "Фото не найдено" }, { status: 404 });

  await prisma.contractPhoto.delete({ where: { id: photo.id } });
  await audit(u, "contract.photo_delete", "contract", photo.contractId, { photoId: photo.id, category: photo.category });

  return NextResponse.json({ ok: true });
}
