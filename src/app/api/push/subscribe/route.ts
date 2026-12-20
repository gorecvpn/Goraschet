import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { validatePushEndpoint } from "@/lib/webPush";

export const dynamic = "force-dynamic";

const SubscribeSchema = z.object({
  endpoint: z.string().min(10).max(2048),
  keys: z.object({
    p256dh: z.string().min(10).max(512),
    auth: z.string().min(10).max(512),
  }),
});

const UnsubscribeSchema = z.object({
  endpoint: z.string().min(1).max(2048).optional(),
  all: z.boolean().optional(),
});

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  }

  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Некорректные данные подписки" }, { status: 400 });
  }

  const { endpoint, keys } = parsed.data;
  if (!validatePushEndpoint(endpoint)) {
    return NextResponse.json({ error: "Некорректный URL endpoint (требуется HTTPS)" }, { status: 400 });
  }

  const userAgent = req.headers.get("user-agent")?.slice(0, 300) ?? null;

  const sub = await prisma.pushSubscription.upsert({
    where: { endpoint },
    update: {
      orgId: u.orgId,
      userId: u.id,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent,
    },
    create: {
      orgId: u.orgId,
      userId: u.id,
      endpoint,
      p256dh: keys.p256dh,
      auth: keys.auth,
      userAgent,
    },
    select: { id: true },
  });

  return NextResponse.json({ ok: true, id: sub.id }, { headers: { "Cache-Control": "no-store" } });
}

export async function DELETE(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401 });
  }

  let body: unknown = {};
  try {
    body = await req.json();
  } catch {
    // allow empty body when unsubscribing
  }

  const parsed = UnsubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Некорректные параметры" }, { status: 400 });
  }

  if (parsed.data.all) {
    const res = await prisma.pushSubscription.deleteMany({
      where: { userId: u.id },
    });
    return NextResponse.json({ ok: true, deleted: res.count }, { headers: { "Cache-Control": "no-store" } });
  }

  if (parsed.data.endpoint) {
    const res = await prisma.pushSubscription.deleteMany({
      where: { userId: u.id, endpoint: parsed.data.endpoint },
    });
    return NextResponse.json({ ok: true, deleted: res.count }, { headers: { "Cache-Control": "no-store" } });
  }

  return NextResponse.json({ ok: true, deleted: 0 }, { headers: { "Cache-Control": "no-store" } });
}
