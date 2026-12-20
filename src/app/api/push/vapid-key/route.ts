import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getVapidPublicKey, isWebPushConfigured } from "@/lib/webPush";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json(
      { error: "Необходима авторизация" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }
  return NextResponse.json(
    {
      enabled: isWebPushConfigured(),
      publicKey: getVapidPublicKey(),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
