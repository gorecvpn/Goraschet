import { NextResponse } from "next/server";
import { openApiSpec } from "@/lib/openapi";
import { appUrl } from "@/lib/url";

export const dynamic = "force-dynamic";

export async function GET() {
  return NextResponse.json(openApiSpec(appUrl()), { headers: { "Access-Control-Allow-Origin": "*" } });
}
