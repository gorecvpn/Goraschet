/** Базовый URL Telegram Bot API (можно переопределить через TELEGRAM_API_BASE). */
export function telegramApiBase(): string {
  return (process.env.TELEGRAM_API_BASE || "https://api.telegram.org").replace(/\/+$/, "");
}

export function telegramMethodUrl(token: string, method: string): string {
  return telegramApiBase() + "/bot" + token + "/" + method;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function errReason(e: unknown, token: string): string {
  const err = e as { name?: string; message?: string; cause?: { code?: string } } | null;
  let s = err?.name === "TimeoutError" || err?.name === "AbortError" ? "таймаут запроса" : String(err?.message ?? e);
  const code = err?.cause?.code;
  if (code) s += " (" + code + ")";
  return token ? s.split(token).join("***") : s;
}

export type TelegramCallResult = { ok: true; data: unknown } | { ok: false; error: string };

/**
 * POST к Telegram Bot API с повторами при сетевых сбоях, 5xx и 429.
 * makeBody вызывается перед каждой попыткой (свежий FormData). 4xx (кроме 429) не повторяются.
 */
export async function telegramPostWithRetry(
  token: string,
  method: string,
  makeBody: () => { body: BodyInit; headers?: Record<string, string> },
  opts: { attempts?: number; timeoutMs?: number } = {},
): Promise<TelegramCallResult> {
  const attempts = opts.attempts ?? 5;
  const timeoutMs = opts.timeoutMs ?? 15000;
  let last = "";
  for (let i = 1; i <= attempts; i++) {
    let delay = 600;
    try {
      const { body, headers } = makeBody();
      const res = await fetch(telegramMethodUrl(token, method), { method: "POST", body, headers, signal: AbortSignal.timeout(timeoutMs) });
      const data = (await res.json().catch(() => null)) as { ok?: boolean; description?: string } | null;
      if (res.ok && data?.ok) return { ok: true, data };
      const desc = data?.description || "HTTP " + res.status;
      if (res.status === 429 || res.status >= 500) {
        last = desc;
        if (res.status === 429) delay = 1500;
      } else {
        return { ok: false, error: desc };
      }
    } catch (e) {
      last = errReason(e, token);
    }
    if (i < attempts) await sleep(delay);
  }
  return { ok: false, error: "не удалось связаться с Telegram после " + attempts + " попыток: " + last };
}
