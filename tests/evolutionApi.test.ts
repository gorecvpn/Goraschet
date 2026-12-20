import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  isEvolutionConfigured,
  orgInstanceName,
  normalizeEvolutionPhone,
  normalizeQrDataUrl,
  sendEvolutionText,
  getEvolutionInstanceStatus,
  connectEvolutionInstance,
} from "../src/lib/evolutionApi";
import { normalizeWhatsappProvider } from "../src/lib/remindersPure";

describe("Evolution API multi-tenant WhatsApp helper", () => {
  const origUrl = process.env.EVOLUTION_API_URL;
  const origKey = process.env.EVOLUTION_API_KEY;

  beforeEach(() => {
    process.env.EVOLUTION_API_URL = "http://evolution-api:8080";
    process.env.EVOLUTION_API_KEY = "super-secret-evo-key";
  });

  afterEach(() => {
    process.env.EVOLUTION_API_URL = origUrl;
    process.env.EVOLUTION_API_KEY = origKey;
    vi.restoreAllMocks();
  });

  it("строит изолированное имя инстанса строго по organizationId", () => {
    expect(orgInstanceName("cmxudkb310000o201gx1d1xzp")).toBe("org_cmxudkb310000o201gx1d1xzp");
    expect(orgInstanceName("org/../../hack!@#")).toBe("org_orghack");
    expect(() => orgInstanceName("   ///   ")).toThrow();
  });

  it("нормализует российские номера и QR data URL", () => {
    expect(normalizeEvolutionPhone("+7 (999) 123-45-67")).toBe("79991234567");
    expect(normalizeEvolutionPhone("89991234567")).toBe("79991234567");
    expect(normalizeEvolutionPhone("9991234567")).toBe("79991234567");
    expect(normalizeEvolutionPhone("123")).toBe("");

    expect(normalizeQrDataUrl("iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(normalizeQrDataUrl("data:image/png;base64,abc")).toBe("data:image/png;base64,abc");
    expect(normalizeQrDataUrl("")).toBeNull();
  });

  it("поддерживает провайдер EVOLUTION в normalizeWhatsappProvider", () => {
    expect(normalizeWhatsappProvider("evolution")).toBe("EVOLUTION");
    expect(normalizeWhatsappProvider("EVOLUTION")).toBe("EVOLUTION");
    expect(normalizeWhatsappProvider("GREEN_API")).toBe("GREEN_API");
    expect(normalizeWhatsappProvider("WEBHOOK")).toBe("WEBHOOK");
    expect(normalizeWhatsappProvider("other")).toBe("NONE");
  });

  it("определяет isEvolutionConfigured и отправляет текст с маскировкой ключа при ошибке", async () => {
    expect(isEvolutionConfigured()).toBe(true);
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ key: { id: "msg1" } }), { status: 201 })
    );
    const okRes = await sendEvolutionText("org123", "8 (928) 555-44-33", "Напоминание");
    expect(okRes).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://evolution-api:8080/message/sendText/org_org123",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ number: "79285554433", text: "Напоминание" }),
      })
    );

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("Unauthorized super-secret-evo-key", { status: 401 })
    );
    const errRes = await sendEvolutionText("org123", "+79285554433", "Тест");
    expect(errRes.ok).toBe(false);
    expect(errRes.error).not.toContain("super-secret-evo-key");
    expect(errRes.error).toContain("[REDACTED]");
  });

  it("возвращает not_created на 404 и open + номер при подключённом инстансе", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("Not found", { status: 404 }));
    const notCreated = await getEvolutionInstanceStatus("orgNew");
    expect(notCreated).toEqual({ configured: true, connected: false, state: "not_created" });

    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ instance: { state: "open" } }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([{ ownerJid: "79991112233@s.whatsapp.net", profileName: "GoraSchet" }]),
          { status: 200 }
        )
      );
    const open = await getEvolutionInstanceStatus("orgActive");
    expect(open).toEqual({
      configured: true,
      connected: true,
      state: "open",
      phone: "79991112233",
      profileName: "GoraSchet",
    });
  });

  it("для 8-значного кода удаляет существующий непривязанный инстанс и создаёт заново с number", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes("/instance/connectionState/")) {
        return new Response(JSON.stringify({ instance: { instanceName: "org_testorg", state: "connecting" } }), { status: 200 });
      }
      if (url.includes("/instance/delete/")) {
        return new Response(JSON.stringify({ status: "SUCCESS" }), { status: 200 });
      }
      if (url.endsWith("/instance/create")) {
        return new Response(
          JSON.stringify({ instance: { instanceName: "org_testorg", status: "connecting" }, qrcode: { pairingCode: "ABCD1234", code: "2@abc", base64: "iVBORw0KGgo=" } }),
          { status: 201 }
        );
      }
      if (url.includes("/instance/connect/")) {
        return new Response(JSON.stringify({ pairingCode: null, code: "2@abc", base64: "iVBORw0KGgo=" }), { status: 200 });
      }
      return new Response("unexpected", { status: 500 });
    });

    const res = await connectEvolutionInstance("testorg", "+7 (999) 123-45-67");
    expect(res.ok).toBe(true);
    expect(res.pairingCode).toBe("ABCD1234");

    const delIdx = calls.findIndex((c) => c.method === "DELETE" && c.url.endsWith("/instance/delete/org_testorg"));
    const createIdx = calls.findIndex((c) => c.method === "POST" && c.url.endsWith("/instance/create"));
    expect(delIdx).toBeGreaterThanOrEqual(0);
    expect(createIdx).toBeGreaterThan(delIdx);
    expect(JSON.parse(calls[createIdx].body ?? "{}")).toEqual({
      instanceName: "org_testorg",
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
      number: "79991234567",
    });
    expect(calls.some((c) => c.url.includes("/instance/connect/"))).toBe(false);
  });

  it("не удаляет подключённый инстанс при запросе 8-значного кода", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ instance: { state: "open" } }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify([{ ownerJid: "79991112233@s.whatsapp.net" }]), { status: 200 }));
    const res = await connectEvolutionInstance("orgActive", "+79991234567");
    expect(res.connected).toBe(true);
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
  });

  it("автоматически сбрасывает зависший инстанс при таймауте (HTTP 0 / AbortError) и возвращает свежий QR", async () => {
    const calls: { url: string; method: string; body?: string }[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
      if (url.includes("/instance/connectionState/")) {
        return new Response(JSON.stringify({ instance: { instanceName: "org_stuck", state: "close" } }), { status: 200 });
      }
      if (url.includes("/instance/connect/")) {
        const err = new Error("The operation was aborted");
        err.name = "AbortError";
        throw err;
      }
      if (url.includes("/instance/delete/")) {
        return new Response(JSON.stringify({ status: "SUCCESS" }), { status: 200 });
      }
      if (url.endsWith("/instance/create")) {
        return new Response(
          JSON.stringify({
            instance: { instanceName: "org_stuck", status: "connecting" },
            qrcode: { base64: "iVBORw0KGgoFreshQR=" },
          }),
          { status: 201 }
        );
      }
      return new Response("unexpected", { status: 500 });
    });

    const res = await connectEvolutionInstance("stuck");
    expect(res.ok).toBe(true);
    expect(res.connected).toBe(false);
    expect(res.qrBase64).toBe("data:image/png;base64,iVBORw0KGgoFreshQR=");

    const connectIdx = calls.findIndex((c) => c.method === "GET" && c.url.endsWith("/instance/connect/org_stuck"));
    const delIdx = calls.findIndex((c) => c.method === "DELETE" && c.url.endsWith("/instance/delete/org_stuck"));
    const createIdx = calls.findIndex((c) => c.method === "POST" && c.url.endsWith("/instance/create"));
    expect(connectIdx).toBeGreaterThanOrEqual(0);
    expect(delIdx).toBeGreaterThan(connectIdx);
    expect(createIdx).toBeGreaterThan(delIdx);
    expect(JSON.parse(calls[createIdx].body ?? "{}")).toEqual({
      instanceName: "org_stuck",
      integration: "WHATSAPP-BAILEYS",
      qrcode: true,
    });
  });

  it("никогда не удаляет уже подключённый (open) инстанс при запросе QR", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ instance: { state: "open" } }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify([{ ownerJid: "79280191020@s.whatsapp.net", profileName: "GoraSchet" }]), { status: 200 })
      );

    const res = await connectEvolutionInstance("orgOpen");
    expect(res).toEqual({
      ok: true,
      connected: true,
      state: "open",
      phone: "79280191020",
      profileName: "GoraSchet",
    });
    expect(fetchMock.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/instance/connect/"))).toBe(false);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/instance/create"))).toBe(false);
  });
});
