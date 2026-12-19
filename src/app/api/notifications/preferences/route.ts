import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { normalizeNotificationPrefs } from "@/lib/notifications";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const defaultDays = Math.min(7, Math.max(1, u.org.reminderDaysBefore || 3));
  const prefs = normalizeNotificationPrefs(u.notificationPrefs, defaultDays);
  return NextResponse.json({
    prefs,
    readIds: u.notificationReadIds ?? [],
  });
}

export async function PATCH(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
  }

  const defaultDays = Math.min(7, Math.max(1, u.org.reminderDaysBefore || 3));
  const current = normalizeNotificationPrefs(u.notificationPrefs, defaultDays);
  const next = normalizeNotificationPrefs({ ...current, ...body }, defaultDays);

  await prisma.user.update({
    where: { id: u.id },
    data: { notificationPrefs: next as unknown as Prisma.InputJsonValue },
  });

  return NextResponse.json({ prefs: next });
}
