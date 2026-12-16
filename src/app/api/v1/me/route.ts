import { NextResponse } from "next/server";
import { authApi, apiError } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  try {
    const { key, org, limit } = await authApi(req, "applications:read");
    return NextResponse.json({ organization: { id: org.id, name: org.name, code: org.code }, key: { name: key.name, prefix: key.prefix, scopes: key.scopes, expires_at: key.expiresAt?.toISOString() ?? null }, rate_limit: { per_minute: 120, remaining: limit.remaining } });
  } catch (e) {
    return apiError(e);
  }
}
