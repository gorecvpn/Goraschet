import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { buildImportTemplateBuffer } from "@/lib/excelImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  if (user.role !== "OWNER") return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });

  const buffer = await buildImportTemplateBuffer();
  return new NextResponse(new Uint8Array(buffer), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": 'attachment; filename="goraschet-import-template.xlsx"',
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
