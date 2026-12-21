import { normalizePhone } from "./normalize";
import { maskSecretInText } from "./remindersPure";

const EVOLUTION_TIMEOUT_MS = 15000;
const CONNECT_TIMEOUT_MS = 12000;

export type EvolutionConnectionState = "open" | "connecting" | "close" | "not_created";

export interface EvolutionInstanceStatus {
  configured: boolean;
  connected: boolean;
  state: EvolutionConnectionState;
  phone?: string;
  profileName?: string;
}

export interface EvolutionConnectResult {
  ok: boolean;
  connected?: boolean;
  state?: EvolutionConnectionState;
  qrBase64?: string | null;
  pairingCode?: string | null;
  phone?: string;
  profileName?: string;
  error?: string;
}

function getEvolutionConfig(): { url: string; apiKey: string } | null {
  const url = (process.env.EVOLUTION_API_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (process.env.EVOLUTION_API_KEY ?? "").trim();
  if (!url || !apiKey) return null;
  return { url, apiKey };
}

/** Возвращает true, если на сервере настроен встроенный Evolution API. */
export function isEvolutionConfigured(): boolean {
  return getEvolutionConfig() !== null;
}

/**
 * Детерминированное имя инстанса WhatsApp строго по ID организации из сессии.
 * Никогда не передавайте сюда пользовательский ввод напрямую.
 */
export function orgInstanceName(organizationId: string): string {
  const clean = organizationId.trim().replace(/[^a-zA-Z0-9_-]/g, "");
  if (!clean) {
    throw new Error("Некорректный идентификатор организации для WhatsApp-инстанса");
  }
  return `org_${clean}`;
}

/** Нормализует номер телефона для Evolution API (формат 79991234567). */
export function normalizeEvolutionPhone(phone: string | null | undefined): string {
  const digits = normalizePhone(phone);
  if (!digits || digits.length < 10) return "";
  return digits;
}

/** Гарантирует data:image/png;base64,... префикс для отображения QR в <img>. */
export function normalizeQrDataUrl(raw: string | null | undefined): string | null {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/")) return trimmed;
  return `data:image/png;base64,${trimmed}`;
}

function extractPhoneFromJid(jid: unknown): string | undefined {
  if (typeof jid !== "string" || !jid.trim()) return undefined;
  const digits = jid.split("@")[0]?.split(":")[0]?.replace(/\D/g, "") ?? "";
  return digits.length >= 10 ? digits : undefined;
}

function normalizeState(raw: unknown): EvolutionConnectionState {
  if (typeof raw !== "string") return "close";
  const v = raw.trim().toLowerCase();
  if (v === "open") return "open";
  if (v === "connecting") return "connecting";
  return "close";
}

async function evoFetch(
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {}
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | unknown[] | null; rawText: string }> {
  const cfg = getEvolutionConfig();
  if (!cfg) {
    return { ok: false, status: 503, data: null, rawText: "Evolution API не настроен на сервере" };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? EVOLUTION_TIMEOUT_MS);
  try {
    const res = await fetch(`${cfg.url}${path}`, {
      method: init.method ?? "GET",
      headers: {
        apikey: cfg.apiKey,
        ...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      signal: controller.signal,
      cache: "no-store",
    });
    const rawText = await res.text().catch(() => "");
    let data: Record<string, unknown> | unknown[] | null = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText) as Record<string, unknown> | unknown[];
      } catch {
        data = null;
      }
    }
    return {
      ok: res.ok,
      status: res.status,
      data,
      rawText: maskSecretInText(rawText, cfg.apiKey),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Ошибка соединения с Evolution API";
    return {
      ok: false,
      status: 0,
      data: null,
      rawText: maskSecretInText(msg, cfg.apiKey),
    };
  } finally {
    clearTimeout(timer);
  }
}

/** Проверяет статус WhatsApp-инстанса организации в Evolution API. */
export async function getEvolutionInstanceStatus(orgId: string): Promise<EvolutionInstanceStatus> {
  if (!isEvolutionConfigured()) {
    return { configured: false, connected: false, state: "not_created" };
  }

  const name = orgInstanceName(orgId);
  const stateRes = await evoFetch(`/instance/connectionState/${encodeURIComponent(name)}`, {
    timeoutMs: 10000,
  });

  if (stateRes.status === 404) {
    return { configured: true, connected: false, state: "not_created" };
  }
  if (!stateRes.ok || !stateRes.data || Array.isArray(stateRes.data)) {
    return { configured: true, connected: false, state: "close" };
  }

  const inst = (stateRes.data.instance ?? stateRes.data) as Record<string, unknown>;
  const state = normalizeState(inst.state);

  let phone: string | undefined;
  let profileName: string | undefined;

  if (state === "open") {
    const listRes = await evoFetch(`/instance/fetchInstances?instanceName=${encodeURIComponent(name)}`, {
      timeoutMs: 10000,
    });
    if (listRes.ok && Array.isArray(listRes.data) && listRes.data.length > 0) {
      const first = listRes.data[0] as Record<string, unknown>;
      phone = extractPhoneFromJid(first.ownerJid ?? first.number);
      if (typeof first.profileName === "string" && first.profileName.trim()) {
        profileName = first.profileName.trim();
      }
    }
  }

  return {
    configured: true,
    connected: state === "open",
    state,
    ...(phone ? { phone } : {}),
    ...(profileName ? { profileName } : {}),
  };
}

function extractQrAndPairing(payload: Record<string, unknown> | unknown[] | null): {
  qrBase64: string | null;
  pairingCode: string | null;
} {
  if (!payload || Array.isArray(payload)) {
    return { qrBase64: null, pairingCode: null };
  }
  const qrObj = (payload.qrcode && typeof payload.qrcode === "object" ? payload.qrcode : null) as Record<string, unknown> | null;
  const rawBase64 =
    (typeof payload.base64 === "string" ? payload.base64 : null) ??
    (qrObj && typeof qrObj.base64 === "string" ? qrObj.base64 : null);
  const rawPairing =
    (typeof payload.pairingCode === "string" ? payload.pairingCode : null) ??
    (qrObj && typeof qrObj.pairingCode === "string" ? qrObj.pairingCode : null);

  return {
    qrBase64: normalizeQrDataUrl(rawBase64),
    pairingCode: rawPairing?.trim() || null,
  };
}

/**
 * Создаёт (при необходимости) и подключает WhatsApp-инстанс компании,
 * возвращая QR-код (base64) и/или 8-значный код привязки по номеру телефона.
 */
export async function connectEvolutionInstance(
  orgId: string,
  phoneNumber?: string
): Promise<EvolutionConnectResult> {
  if (!isEvolutionConfigured()) {
    return { ok: false, error: "Встроенный WhatsApp-шлюз не настроен на сервере" };
  }

  const name = orgInstanceName(orgId);
  const digits = phoneNumber ? normalizeEvolutionPhone(phoneNumber) : "";
  if (phoneNumber && phoneNumber.trim() && !digits) {
    return { ok: false, error: "Введите корректный номер телефона (например, +7 999 123-45-67)" };
  }

  const current = await getEvolutionInstanceStatus(orgId);
  if (current.connected) {
    return {
      ok: true,
      connected: true,
      state: "open",
      phone: current.phone,
      profileName: current.profileName,
    };
  }

  let qrBase64: string | null = null;
  let pairingCode: string | null = null;

  // Evolution API v2.3.8 не выдаёт 8-значный код привязки для уже созданного
  // инстанса без номера (например, после «Показать QR-код»):
  // GET /instance/connect/<name>?number=... возвращает pairingCode: null.
  // Поэтому для запроса кода удаляем непривязанный инстанс и создаём его заново
  // через POST /instance/create с number — тогда pairingCode приходит сразу.
  let instanceMissing = current.state === "not_created";
  if (digits && !instanceMissing) {
    const delRes = await evoFetch(`/instance/delete/${encodeURIComponent(name)}`, {
      method: "DELETE",
      timeoutMs: 10000,
    });
    if (!delRes.ok && delRes.status !== 404) {
      return {
        ok: false,
        error: `Не удалось подготовить сессию WhatsApp для кода привязки (HTTP ${delRes.status})`,
      };
    }
    instanceMissing = true;
  }

  if (instanceMissing) {
    const createRes = await evoFetch("/instance/create", {
      method: "POST",
      body: {
        instanceName: name,
        integration: "WHATSAPP-BAILEYS",
        qrcode: true,
        ...(digits ? { number: digits } : {}),
      },
      timeoutMs: 20000,
    });
    if (!createRes.ok && createRes.status !== 403 && createRes.status !== 409) {
      return {
        ok: false,
        error: `Не удалось создать сессию WhatsApp (HTTP ${createRes.status})`,
      };
    }
    const extracted = extractQrAndPairing(createRes.data);
    qrBase64 = extracted.qrBase64;
    pairingCode = extracted.pairingCode;
  }

  const needsCode = () => (!qrBase64 && !digits) || (digits && !pairingCode);

  if (needsCode()) {
    const query = digits ? `?number=${encodeURIComponent(digits)}` : "";
    const connectRes = await evoFetch(`/instance/connect/${encodeURIComponent(name)}${query}`, {
      timeoutMs: CONNECT_TIMEOUT_MS,
    });
    if (connectRes.ok) {
      const extracted = extractQrAndPairing(connectRes.data);
      if (extracted.qrBase64) qrBase64 = extracted.qrBase64;
      if (extracted.pairingCode) pairingCode = extracted.pairingCode;
    }

    if (!connectRes.ok || needsCode()) {
      // Если connect ответил 200, но без QR/кода — проверяем, не успела ли сессия открыться,
      // чтобы никогда не удалять уже подключённый (open) инстанс.
      if (connectRes.ok) {
        const liveCheck = await getEvolutionInstanceStatus(orgId);
        if (liveCheck.connected) {
          return {
            ok: true,
            connected: true,
            state: "open",
            phone: liveCheck.phone,
            profileName: liveCheck.profileName,
          };
        }
      }

      // Автосброс зависшей сессии (LOGOUT/401, таймаут HTTP 0, 5xx или пустой ответ):
      // best-effort удаляем сломанный непривязанный инстанс и создаём свежий.
      if (connectRes.status !== 404) {
        await evoFetch(`/instance/delete/${encodeURIComponent(name)}`, {
          method: "DELETE",
          timeoutMs: 8000,
        });
      }

      const retryCreate = await evoFetch("/instance/create", {
        method: "POST",
        body: {
          instanceName: name,
          integration: "WHATSAPP-BAILEYS",
          qrcode: true,
          ...(digits ? { number: digits } : {}),
        },
        timeoutMs: 15000,
      });
      if (!retryCreate.ok) {
        return {
          ok: false,
          error: `Не удалось получить код подключения WhatsApp (HTTP ${retryCreate.status})`,
        };
      }
      const extracted = extractQrAndPairing(retryCreate.data);
      qrBase64 = extracted.qrBase64;
      pairingCode = extracted.pairingCode;
    }
  }

  if (!qrBase64 && !pairingCode) {
    const recheck = await getEvolutionInstanceStatus(orgId);
    if (recheck.connected) {
      return {
        ok: true,
        connected: true,
        state: "open",
        phone: recheck.phone,
        profileName: recheck.profileName,
      };
    }
    return {
      ok: false,
      error: "WhatsApp-шлюз ещё запускает сессию. Повторите через пару секунд.",
    };
  }

  return {
    ok: true,
    connected: false,
    state: "connecting",
    qrBase64,
    pairingCode,
  };
}

/** Отключает WhatsApp-сессию организации и очищает инстанс для чистой повторной привязки. */
export async function disconnectEvolutionInstance(orgId: string): Promise<{ ok: boolean; error?: string }> {
  if (!isEvolutionConfigured()) {
    return { ok: false, error: "Встроенный WhatsApp-шлюз не настроен на сервере" };
  }
  const name = orgInstanceName(orgId);

  await evoFetch(`/instance/logout/${encodeURIComponent(name)}`, {
    method: "DELETE",
    timeoutMs: 10000,
  });
  const delRes = await evoFetch(`/instance/delete/${encodeURIComponent(name)}`, {
    method: "DELETE",
    timeoutMs: 10000,
  });
  if (!delRes.ok && delRes.status !== 404) {
    return { ok: false, error: `Не удалось отключить WhatsApp (HTTP ${delRes.status})` };
  }
  return { ok: true };
}

/** Отправляет текстовое сообщение через Evolution API от имени инстанса организации. */
export async function sendEvolutionText(
  orgId: string,
  phone: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  if (!isEvolutionConfigured()) {
    return { ok: false, error: "Встроенный WhatsApp-шлюз не настроен на сервере" };
  }
  const digits = normalizeEvolutionPhone(phone);
  if (!digits) {
    return { ok: false, error: "Некорректный номер телефона получателя" };
  }
  const trimmedText = text.trim();
  if (!trimmedText) {
    return { ok: false, error: "Текст сообщения пуст" };
  }

  const name = orgInstanceName(orgId);
  const res = await evoFetch(`/message/sendText/${encodeURIComponent(name)}`, {
    method: "POST",
    body: {
      number: digits,
      text: trimmedText,
    },
    timeoutMs: EVOLUTION_TIMEOUT_MS,
  });

  if (!res.ok) {
    if (res.status === 404) {
      return { ok: false, error: "WhatsApp компании не подключён. Отсканируйте QR-код в настройках." };
    }
    return {
      ok: false,
      error: `Встроенный WhatsApp ответил HTTP ${res.status}${res.rawText ? ": " + res.rawText.slice(0, 120) : ""}`,
    };
  }
  return { ok: true };
}

/**
 * Отправляет документ (PDF) через Evolution API v2.3.8 от имени инстанса организации.
 * POST /message/sendMedia/{instance}: для document имя файла передаётся в поле `fileName`.
 */
export async function sendEvolutionDocument(
  orgId: string,
  phone: string,
  doc: { buffer: Uint8Array | Buffer; fileName: string; mimetype?: string; caption?: string }
): Promise<{ ok: boolean; error?: string; notConnected?: boolean }> {
  if (!isEvolutionConfigured()) {
    return { ok: false, notConnected: true, error: "Встроенный WhatsApp-шлюз не настроен на сервере" };
  }
  const digits = normalizeEvolutionPhone(phone);
  if (!digits) {
    return { ok: false, error: "Некорректный номер телефона получателя" };
  }
  const name = orgInstanceName(orgId);
  const res = await evoFetch(`/message/sendMedia/${encodeURIComponent(name)}`, {
    method: "POST",
    body: {
      number: digits,
      mediatype: "document",
      mimetype: doc.mimetype ?? "application/pdf",
      fileName: doc.fileName,
      caption: doc.caption ?? "",
      media: Buffer.from(doc.buffer).toString("base64"),
    },
    timeoutMs: 45000,
  });

  if (!res.ok) {
    if (res.status === 404 || (res.status === 400 && /not connected|close|Connection Closed/i.test(res.rawText))) {
      return {
        ok: false,
        notConnected: true,
        error: "WhatsApp компании не подключён. Отсканируйте QR-код в настройках.",
      };
    }
    return {
      ok: false,
      error: `Встроенный WhatsApp ответил HTTP ${res.status}${res.rawText ? ": " + res.rawText.slice(0, 120) : ""}`,
    };
  }
  return { ok: true };
}
