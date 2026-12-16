import { createHash } from "crypto";
import { NextResponse } from "next/server";
import type { ApiKey, Organization } from "@prisma/client";
import { prisma } from "./db";
import { canWrite } from "./subscription";
import { getPlan } from "./plans";

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public headers: Record<string, string> = {}) { super(message); }
}

export function apiError(e: unknown) {
  if (e instanceof ApiError) return NextResponse.json({ error: { code: e.code, message: e.message } }, { status: e.status, headers: e.headers });
  if (e instanceof Error && !(e as { code?: string }).code) return NextResponse.json({ error: { code: "validation_failed", message: e.message } }, { status: 400 });
  console.error(e);
  return NextResponse.json({ error: { code: "internal", message: "Внутренняя ошибка, повторите позже" } }, { status: 500 });
}

const buckets = new Map<string, { n: number; reset: number }>();
const LIMIT = 120;

export async function authApi(req: Request, scope: "applications:read" | "applications:write"): Promise<{ key: ApiKey; org: Organization; limit: { remaining: number } }> {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/.exec(h);
  if (!m) throw new ApiError(401, "unauthorized", "Нужен заголовок Authorization: Bearer <ключ>");
  const key = await prisma.apiKey.findUnique({ where: { keyHash: createHash("sha256").update(m[1]).digest("hex") }, include: { org: true } });
  if (!key || key.revokedAt || (key.expiresAt && key.expiresAt < new Date())) throw new ApiError(401, "unauthorized", "Ключ не найден, истёк или отозван");
  if (!canWrite(key.org)) throw new ApiError(402, "subscription_locked", "Подписка организации неактивна");
  if (!getPlan(key.org.plan).api) throw new ApiError(403, "subscription_locked", "Тариф без доступа к API");
  const ok = key.scopes.includes(scope) || (scope === "applications:read" && key.scopes.includes("applications:write"));
  if (!ok) throw new ApiError(403, "forbidden_scope", "У ключа нет скоупа " + scope);
  if (key.allowedIps.length) {
    const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? req.headers.get("x-real-ip") ?? "";
    if (!key.allowedIps.includes(ip)) throw new ApiError(403, "ip_not_allowed", "Адрес не в списке разрешённых");
  }
  const now = Date.now();
  const b = buckets.get(key.id);
  if (!b || b.reset < now) buckets.set(key.id, { n: 1, reset: now + 60000 });
  else if (++b.n > LIMIT) throw new ApiError(429, "rate_limited", "Слишком много запросов", { "Retry-After": String(Math.ceil((b.reset - now) / 1000)) });
  void prisma.apiKey.update({ where: { id: key.id }, data: { lastUsedAt: new Date() } }).catch(() => {});
  return { key, org: key.org, limit: { remaining: LIMIT - (buckets.get(key.id)?.n ?? 0) } };
}

export function bodyHash(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

export function serializeApplication(a: { id: string; externalId: string | null; status: string; source: string; fullName: string; phone: string; productName: string; price: number; downPayment: number; termMonths: number; tariffId: string | null; markup: number; monthly: number; items: unknown; guarantors: unknown; reasonCode: string | null; decidedAt: Date | null; approvalExpiresAt: Date | null; createdAt: Date; contract?: { id: string; number: number } | null }) {
  const outcome = ["APPROVED", "CONTRACTED"].includes(a.status) ? "approved" : a.status === "REJECTED" ? "rejected" : a.status === "CANCELLED" ? "cancelled" : null;
  return {
    id: a.id, external_id: a.externalId, status: a.status.toLowerCase(), source: a.source.toLowerCase(),
    applicant: { full_name: a.fullName, phone: a.phone },
    deal: { product_name: a.productName, purchase_price: a.price, down_payment: a.downPayment, months: a.termMonths, tariff_id: a.tariffId, markup: a.markup, monthly_payment: a.monthly, items: a.items },
    guarantors: ((a.guarantors as { fullName: string; phone: string; relation?: string }[]) ?? []).map((g, i) => ({ id: String(i + 1), full_name: g.fullName, phone: g.phone, relation: g.relation ?? null })),
    decision: { outcome, reason_code: a.reasonCode, decided_at: a.decidedAt?.toISOString() ?? null, expires_at: a.approvalExpiresAt?.toISOString() ?? null },
    contract: a.contract ? { id: a.contract.id, number: a.contract.number } : null,
    created_at: a.createdAt.toISOString(),
  };
}
