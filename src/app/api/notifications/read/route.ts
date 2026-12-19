import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { mergeReadIds } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as { ids?: unknown; clear?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  if (body.clear === true) {
    await prisma.user.update({
      where: { id: u.id },
      data: { notificationReadIds: [] },
    });
    return NextResponse.json({ readIds: [] });
  }

  const incoming = Array.isArray(body.ids)
    ? body.ids.filter((x): x is string => typeof x === "string" && x.length > 0 && x.length <= 120)
    : [];

  const merged = mergeReadIds(u.notificationReadIds ?? [], incoming);
  await prisma.user.update({
    where: { id: u.id },
    data: { notificationReadIds: merged },
  });

  return NextResponse.json({ readIds: merged });
}
