import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseImportBuffer } from "@/lib/excelImport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024; // 10 МБ

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  if (user.role !== "OWNER") return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });

  try {
    const fd = await req.formData();
    const file = fd.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Выберите файл .xlsx или .csv" }, { status: 400 });
    }
    if (file.size === 0) {
      return NextResponse.json({ error: "Файл пустой" }, { status: 400 });
    }
    if (file.size > MAX_IMPORT_FILE_BYTES) {
      return NextResponse.json({ error: "Файл слишком большой (максимум 10 МБ)" }, { status: 400 });
    }

    const buf = Buffer.from(await file.arrayBuffer());
    const result = await parseImportBuffer(buf, file.name);
    return NextResponse.json({
      ok: true,
      filename: file.name,
      validCount: result.rows.length,
      errorCount: result.errors.length,
      rows: result.rows.slice(0, 25),
      errors: result.errors.slice(0, 50),
    });
  } catch {
    return NextResponse.json({ error: "Не удалось прочитать файл импорта" }, { status: 400 });
  }
}
