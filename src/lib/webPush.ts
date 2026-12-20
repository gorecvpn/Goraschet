import * as webpush from "web-push";
import { prisma } from "./db";

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
}

export interface StoredPushSubscription {
  id?: string;
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSendResult {
  ok: boolean;
  expired: boolean;
  skipped?: boolean;
  statusCode?: number;
  error?: string;
}

export interface PushBatchResult {
  sent: number;
  failed: number;
  expired: number;
}

export function getVapidConfig() {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || "";
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || "";
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:support@goraschet.ru";
  return { publicKey, privateKey, subject };
}

export function isWebPushConfigured(): boolean {
  const { publicKey, privateKey } = getVapidConfig();
  return Boolean(publicKey && privateKey);
}

export function getVapidPublicKey(): string | null {
  if (!isWebPushConfigured()) return null;
  return getVapidConfig().publicKey;
}

export function validatePushEndpoint(endpoint: string): boolean {
  if (!endpoint || endpoint.length > 2048) return false;
  try {
    const parsed = new URL(endpoint);
    return parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function formatPushPayload(payload: PushPayload): string {
  const url = payload.url && payload.url.startsWith("/") ? payload.url : "/dashboard";
  return JSON.stringify({
    title: payload.title.trim() || "ГораСчёт",
    body: payload.body.trim(),
    url,
    tag: payload.tag?.trim() || "goraschet-general",
  });
}

export interface WebPushDeps {
  sendNotification?: typeof webpush.sendNotification;
  setVapidDetails?: typeof webpush.setVapidDetails;
  deleteExpired?: (endpoint: string) => Promise<void>;
}

export async function sendPushToSubscription(
  sub: StoredPushSubscription,
  payload: PushPayload,
  deps?: WebPushDeps,
): Promise<PushSendResult> {
  const { publicKey, privateKey, subject } = getVapidConfig();
  if (!publicKey || !privateKey) {
    return { ok: false, expired: false, skipped: true };
  }

  const setVapid = deps?.setVapidDetails ?? webpush.setVapidDetails.bind(webpush);
  const sendFn = deps?.sendNotification ?? webpush.sendNotification.bind(webpush);
  const deleteExpired =
    deps?.deleteExpired ??
    (async (endpoint: string) => {
      await prisma.pushSubscription.deleteMany({ where: { endpoint } }).catch(() => {});
    });

  try {
    setVapid(subject, publicKey, privateKey);
    await sendFn(
      {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      },
      formatPushPayload(payload),
      { TTL: 86400 },
    );
    return { ok: true, expired: false };
  } catch (err: unknown) {
    const statusCode =
      typeof err === "object" && err !== null && "statusCode" in err
        ? Number((err as { statusCode?: unknown }).statusCode)
        : undefined;
    if (statusCode === 404 || statusCode === 410) {
      await deleteExpired(sub.endpoint);
      return { ok: false, expired: true, statusCode };
    }
    const message = err instanceof Error ? err.message : "Ошибка отправки push";
    return { ok: false, expired: false, statusCode, error: message };
  }
}

async function sendToSubscriptions(
  subs: StoredPushSubscription[],
  payload: PushPayload,
  deps?: WebPushDeps,
): Promise<PushBatchResult> {
  if (!isWebPushConfigured() || subs.length === 0) {
    return { sent: 0, failed: 0, expired: 0 };
  }
  const results = await Promise.all(subs.map((s) => sendPushToSubscription(s, payload, deps)));
  let sent = 0;
  let failed = 0;
  let expired = 0;
  for (const r of results) {
    if (r.ok) sent++;
    else if (r.expired) expired++;
    else if (!r.skipped) failed++;
  }
  return { sent, failed, expired };
}

export async function sendPushToOrg(orgId: string, payload: PushPayload): Promise<PushBatchResult> {
  if (!isWebPushConfigured()) return { sent: 0, failed: 0, expired: 0 };
  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { orgId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return await sendToSubscriptions(subs, payload);
  } catch {
    return { sent: 0, failed: 0, expired: 0 };
  }
}

export async function sendPushToUser(userId: string, payload: PushPayload): Promise<PushBatchResult> {
  if (!isWebPushConfigured()) return { sent: 0, failed: 0, expired: 0 };
  try {
    const subs = await prisma.pushSubscription.findMany({
      where: { userId },
      select: { id: true, endpoint: true, p256dh: true, auth: true },
    });
    return await sendToSubscriptions(subs, payload);
  } catch {
    return { sent: 0, failed: 0, expired: 0 };
  }
}

export function buildReminderPushSummary(counts: {
  total: number;
  overdue?: number;
  dueToday?: number;
  upcoming?: number;
}): string {
  const parts: string[] = [];
  if (counts.overdue && counts.overdue > 0) parts.push(`просрочено: ${counts.overdue}`);
  if (counts.dueToday && counts.dueToday > 0) parts.push(`сегодня: ${counts.dueToday}`);
  if (counts.upcoming && counts.upcoming > 0) parts.push(`скоро: ${counts.upcoming}`);
  if (parts.length > 0) {
    return `Напоминаний по платежам: ${counts.total} (${parts.join(", ")})`;
  }
  return `Напоминаний по платежам: ${counts.total}`;
}
