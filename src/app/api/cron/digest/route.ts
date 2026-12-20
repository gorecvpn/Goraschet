import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { runMorningDigest } from "@/lib/morningDigest";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

function isAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const auth = req.headers.get("authorization");
  const candidate = auth?.startsWith("Bearer ") ? auth.slice(7) : (req.headers.get("x-cron-secret") ?? "");
  if (!candidate) return false;
  const a = Buffer.from(secret);
  const b = Buffer.from(candidate);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function handle(req: Request) {
  if (!isAuthorized(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const digest = await runMorningDigest();
  return NextResponse.json({ ok: true, digest, ranAt: new Date().toISOString() });
}

export async function POST(req: Request) { return handle(req); }
export async function GET(req: Request) { return handle(req); }
