import { createHmac, randomBytes } from "crypto";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";

export function newWebhookSecret() {
  return "whsec_" + randomBytes(24).toString("base64url");
}

export function signPayload(secret: string, t: number, body: string) {
  return createHmac("sha256", secret).update(t + "." + body).digest("hex");
}

/** Ставит событие в очередь для всех активных адресов организации и сразу пытается доставить. */
export async function emitEvent(orgId: string, event: string, data: Prisma.InputJsonValue) {
  const hooks = await prisma.webhook.findMany({ where: { orgId, active: true } });
  if (!hooks.length) return;
  const created = [];
  for (const h of hooks) {
    const id = "evt_" + randomBytes(10).toString("hex");
    created.push(await prisma.webhookDelivery.create({ data: { webhookId: h.id, event, payload: { id, type: event, created_at: new Date().toISOString(), data } } }));
  }
  // доставка без ожидания ответа пользователю
  void Promise.allSettled(created.map((d) => deliver(d.id)));
}

const BACKOFF_MIN = [1, 5, 30, 120, 720];

export async function deliver(deliveryId: string) {
  const d = await prisma.webhookDelivery.findUnique({ where: { id: deliveryId }, include: { webhook: true } });
  if (!d || d.status === "DELIVERED" || !d.webhook.active) return;
  // события одного адреса — по порядку
  const earlier = await prisma.webhookDelivery.count({ where: { webhookId: d.webhookId, status: "PENDING", createdAt: { lt: d.createdAt } } });
  if (earlier > 0) return;
  const body = JSON.stringify(d.payload);
  const t = Math.floor(Date.now() / 1000);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Goraschet-Event": d.event,
    "X-Goraschet-Delivery": d.id,
    "X-Goraschet-Signature": "t=" + t + ",v1=" + signPayload(d.webhook.secret, t, body),
  };
  if (d.webhook.basicUser) headers.Authorization = "Basic " + Buffer.from(d.webhook.basicUser + ":" + (d.webhook.basicPass ?? ""), "utf8").toString("base64");
  let ok = false, code: number | null = null, error: string | null = null;
  try {
    const res = await fetch(d.webhook.url, { method: "POST", headers, body, signal: AbortSignal.timeout(10000) });
    code = res.status;
    ok = res.ok;
    if (!ok) error = "HTTP " + res.status;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }
  const attempts = d.attempts + 1;
  await prisma.webhookDelivery.update({
    where: { id: d.id },
    data: ok
      ? { status: "DELIVERED", attempts, responseCode: code, error: null, deliveredAt: new Date() }
      : attempts >= BACKOFF_MIN.length + 1
        ? { status: "FAILED", attempts, responseCode: code, error }
        : { attempts, responseCode: code, error, nextAttemptAt: new Date(Date.now() + BACKOFF_MIN[attempts - 1] * 60000) },
  });
}

/** Повторная доставка — вызывается из cron. */
export async function retryDueDeliveries() {
  const due = await prisma.webhookDelivery.findMany({ where: { status: "PENDING", nextAttemptAt: { lte: new Date() } }, orderBy: { createdAt: "asc" }, take: 100 });
  for (const d of due) await deliver(d.id);
  return due.length;
}
