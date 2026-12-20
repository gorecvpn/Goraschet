import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import pkg from "../../../../package.json";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: { rating?: unknown; comment?: unknown };
  try {
    body = (await req.json()) as { rating?: unknown; comment?: unknown };
  } catch {
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  }

  const rating = typeof body.rating === "number" ? Math.round(body.rating) : NaN;
  if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
    return NextResponse.json({ error: "Оценка должна быть от 1 до 5" }, { status: 400 });
  }

  const comment =
    typeof body.comment === "string" ? body.comment.trim().slice(0, 1000) : "";

  await audit(u, "app.feedback", "organization", u.orgId, {
    rating,
    comment: comment || null,
    version: pkg.version,
  });

  return NextResponse.json({ ok: true, rating });
}
