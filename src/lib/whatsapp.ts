// Отправка сообщений в WhatsApp через подключаемых провайдеров.
// По умолчанию (WHATSAPP_PROVIDER=none) сообщения не уходят сами — формируются ссылки wa.me,
// которые сотрудник открывает одним нажатием.
import { normalizePhone } from "./normalize";

export interface SendResult { ok: boolean; error?: string; providerId?: string }
export interface WhatsAppSender { name: string; auto: boolean; send(phone: string, text: string): Promise<SendResult> }

class LinkOnlySender implements WhatsAppSender {
  name = "Ссылки wa.me (вручную)";
  auto = false;
  async send(): Promise<SendResult> {
    return { ok: false, error: "manual" };
  }
}

/** GREEN-API: номер компании подключается по QR-коду в личном кабинете GREEN-API. */
class GreenApiSender implements WhatsAppSender {
  name = "GREEN-API";
  auto = true;
  constructor(private base: string, private id: string, private token: string) {}
  async send(phone: string, text: string): Promise<SendResult> {
    try {
      const res = await fetch(this.base.replace(/\/$/, "") + "/waInstance" + this.id + "/sendMessage/" + this.token, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ chatId: normalizePhone(phone) + "@c.us", message: text }),
        signal: AbortSignal.timeout(15000),
      });
      const body = (await res.json().catch(() => ({}))) as { idMessage?: string };
      return res.ok ? { ok: true, providerId: body.idMessage } : { ok: false, error: "HTTP " + res.status };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

/** Универсальный вебхук: POST { phone, text } на ваш адрес (свой шлюз, Wazzup, n8n и т. п.). */
class WebhookSender implements WhatsAppSender {
  name = "Вебхук";
  auto = true;
  constructor(private url: string, private token?: string) {}
  async send(phone: string, text: string): Promise<SendResult> {
    try {
      const res = await fetch(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(this.token ? { Authorization: "Bearer " + this.token } : {}) },
        body: JSON.stringify({ phone: normalizePhone(phone), text }),
        signal: AbortSignal.timeout(15000),
      });
      return res.ok ? { ok: true } : { ok: false, error: "HTTP " + res.status };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

export function getSender(env: NodeJS.ProcessEnv = process.env): WhatsAppSender {
  const p = (env.WHATSAPP_PROVIDER ?? "none").toLowerCase();
  if (p === "greenapi" && env.GREENAPI_ID_INSTANCE && env.GREENAPI_TOKEN) return new GreenApiSender(env.GREENAPI_URL ?? "https://api.green-api.com", env.GREENAPI_ID_INSTANCE, env.GREENAPI_TOKEN);
  if (p === "webhook" && env.WHATSAPP_WEBHOOK_URL) return new WebhookSender(env.WHATSAPP_WEBHOOK_URL, env.WHATSAPP_WEBHOOK_TOKEN);
  return new LinkOnlySender();
}
