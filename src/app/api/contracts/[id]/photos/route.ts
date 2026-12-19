import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { canManageContracts, contractScope } from "@/lib/access";
import {
  MAX_PHOTOS_PER_ENTITY,
  decodeBase64Image,
  isValidCategory,
  type PhotoMeta,
} from "@/lib/photos";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const contract = await prisma.contract.findFirst({
    where: { id, ...contractScope(u) },
    select: { id: true },
  });
  if (!contract) return NextResponse.json({ error: "Договор не найден" }, { status: 404 });

  const photos = await prisma.contractPhoto.findMany({
    where: { orgId: u.orgId, contractId: contract.id },
    orderBy: { createdAt: "desc" },
    select: { id: true, category: true, label: true, mimeType: true, sizeBytes: true, createdAt: true },
  });

  const items: PhotoMeta[] = photos.map((p) => ({
    id: p.id,
    category: p.category,
    label: p.label,
    mimeType: p.mimeType,
    sizeBytes: p.sizeBytes,
    createdAt: p.createdAt.toISOString(),
    url: `/api/photos/contract/${p.id}`,
  }));

  return NextResponse.json({ photos: items });
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!canManageContracts(u)) {
    return NextResponse.json({ error: "Недостаточно прав для загрузки фото" }, { status: 403 });
  }
  const { id } = await ctx.params;

  const contract = await prisma.contract.findFirst({
    where: { id, ...contractScope(u) },
    select: { id: true },
  });
  if (!contract) return NextResponse.json({ error: "Договор не найден" }, { status: 404 });

  const count = await prisma.contractPhoto.count({ where: { orgId: u.orgId, contractId: contract.id } });
  if (count >= MAX_PHOTOS_PER_ENTITY) {
    return NextResponse.json(
      { error: `Максимум ${MAX_PHOTOS_PER_ENTITY} фото на один договор` },
      { status: 400 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    dataUrl?: unknown;
    category?: unknown;
    label?: unknown;
  } | null;

  if (!body || typeof body.dataUrl !== "string") {
    return NextResponse.json({ error: "Не передано изображение" }, { status: 400 });
  }

  const rawCategory = typeof body.category === "string" ? body.category : "PRODUCT";
  const category = isValidCategory("contract", rawCategory) ? rawCategory : "OTHER";
  const label = typeof body.label === "string" && body.label.trim() ? body.label.trim().slice(0, 80) : null;

  let decoded: { mimeType: string; buffer: Buffer };
  try {
    decoded = decodeBase64Image(body.dataUrl);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Ошибка изображения" },
      { status: 400 },
    );
  }

  const created = await prisma.contractPhoto.create({
    data: {
      orgId: u.orgId,
      contractId: contract.id,
      category,
      label,
      mimeType: decoded.mimeType,
      sizeBytes: decoded.buffer.length,
      data: new Uint8Array(decoded.buffer),
      uploadedById: u.id,
    },
    select: { id: true, category: true, label: true, mimeType: true, sizeBytes: true, createdAt: true },
  });

  await audit(u, "contract.photo_upload", "contract", contract.id, { photoId: created.id, category });

  const photo: PhotoMeta = {
    id: created.id,
    category: created.category,
    label: created.label,
    mimeType: created.mimeType,
    sizeBytes: created.sizeBytes,
    createdAt: created.createdAt.toISOString(),
    url: `/api/photos/contract/${created.id}`,
  };

  return NextResponse.json({ photo }, { status: 201 });
}
