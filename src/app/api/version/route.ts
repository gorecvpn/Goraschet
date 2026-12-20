import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET() {
  const version =
    process.env.NEXT_PUBLIC_APP_VERSION ||
    process.env.BUILD_SHA ||
    process.env.npm_package_version ||
    "0.1.0";
  return NextResponse.json(
    { version },
    { headers: { "Cache-Control": "no-store, no-cache, must-revalidate" } },
  );
}
