import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canManageContracts } from "@/lib/access";
import { detectImageMime } from "@/lib/photos";
import { parseRussianPassportText } from "@/lib/passportOcr";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_OCR_IMAGE_BYTES = 8 * 1024 * 1024; // 8 МБ
const VISION_TIMEOUT_MS = 25000;

async function recognizeWithVisionApi(
  buffer: Buffer,
  mimeType: string
): Promise<{ rawText: string } | null> {
  const xaiKey = process.env.XAI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  const apiKey = xaiKey || openaiKey;
  if (!apiKey) return null;

  const endpoint = xaiKey
    ? "https://api.x.ai/v1/chat/completions"
    : "https://api.openai.com/v1/chat/completions";
  const model = xaiKey ? "grok-2-vision-1212" : "gpt-4o-mini";

  const dataUrl = `data:${mimeType};base64,${buffer.toString("base64")}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), VISION_TIMEOUT_MS);

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      signal: controller.signal,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 500,
        messages: [
          {
            role: "user",
            content: [
              {
                type: "text",
                text:
                  "Перепиши текст с фото паспорта РФ строго как на изображении (без выдумывания). " +
                  "Укажи строки: Фамилия, Имя, Отчество, Дата рождения (ДД.ММ.ГГГГ), Серия и номер паспорта (XXXX XXXXXX), Адрес (если виден на фото).",
              },
              {
                type: "image_url",
                image_url: { url: dataUrl },
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      throw new Error(`Vision API HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawText = json.choices?.[0]?.message?.content?.trim() ?? "";
    return { rawText };
  } finally {
    clearTimeout(timer);
  }
}

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  }
  if (!canManageContracts(user)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }

  let buffer: Buffer;
  const contentType = req.headers.get("content-type") ?? "";
  try {
    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const file = formData.get("file");
      if (!(file instanceof File)) {
        return NextResponse.json({ error: "Загрузите фото паспорта" }, { status: 400 });
      }
      if (file.size === 0) {
        return NextResponse.json({ error: "Пустой файл изображения" }, { status: 400 });
      }
      if (file.size > MAX_OCR_IMAGE_BYTES) {
        return NextResponse.json({ error: "Файл слишком большой (максимум 8 МБ)" }, { status: 400 });
      }
      buffer = Buffer.from(await file.arrayBuffer());
    } else {
      const body = (await req.json()) as { imageBase64?: string };
      const raw = body?.imageBase64?.trim() ?? "";
      const m = /^data:image\/(?:jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(raw);
      if (!m) {
        return NextResponse.json({ error: "Поддерживаются только фото JPEG, PNG или WebP" }, { status: 400 });
      }
      buffer = Buffer.from(m[1], "base64");
      if (buffer.length === 0 || buffer.length > MAX_OCR_IMAGE_BYTES) {
        return NextResponse.json({ error: "Размер фото должен быть до 8 МБ" }, { status: 400 });
      }
    }
  } catch {
    return NextResponse.json({ error: "Не удалось прочитать файл изображения" }, { status: 400 });
  }

  const mimeType = detectImageMime(buffer);
  if (!mimeType) {
    return NextResponse.json(
      { error: "Файл не является корректным изображением JPEG, PNG или WebP" },
      { status: 400 }
    );
  }

  const hasVisionKey = Boolean(process.env.XAI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim());
  if (!hasVisionKey) {
    return NextResponse.json({
      ok: true,
      mode: "client_ocr",
      parsed: null,
    });
  }

  try {
    const vision = await recognizeWithVisionApi(buffer, mimeType);
    const parsed = parseRussianPassportText(vision?.rawText ?? "");
    return NextResponse.json({
      ok: true,
      mode: "vision",
      parsed,
    });
  } catch {
    // Fallback to in-browser OCR if Vision API temporarily failed
    return NextResponse.json({
      ok: true,
      mode: "client_ocr",
      parsed: null,
    });
  }
}
