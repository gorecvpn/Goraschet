import { NextResponse } from "next/server";
import { z } from "zod";
import type { ApplicationStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { authApi, apiError, ApiError, bodyHash, serializeApplication } from "@/lib/api";
import { createApplication } from "@/lib/applications";

export const dynamic = "force-dynamic";

const kop = z.number().int().nonnegative().max(1_000_000_000_000);
const person = {
  full_name: z.string().min(3).max(200),
  phone: z.string().min(10).max(30),
  monthly_income: kop.optional(),
  passport_series: z.string().max(10).optional(),
  passport_number: z.string().max(20).optional(),
  address: z.string().max(500).optional(),
  workplace: z.string().max(300).optional(),
};
const Body = z.object({
  external_id: z.string().max(128).optional(),
  applicant: z.object(person),
  deal: z.object({
    product_name: z.string().max(200).optional(),
    purchase_price: kop.optional(),
    items: z.array(z.object({ external_id: z.string().max(128).optional(), product_name: z.string().min(1).max(200), quantity: z.number().int().min(1).max(100000), purchase_price: kop })).max(100).optional(),
    down_payment: kop.default(0),
    months: z.number().int().min(1).max(120),
    tariff_id: z.string().optional(),
    markup_percent: z.number().min(0).max(1000).optional(),
  }),
  guarantors: z.array(z.object({ ...person, relation: z.string().max(100).optional(), birth_date: z.string().optional() })).max(2).optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
});

export async function POST(req: Request) {
  try {
    const { key, org } = await authApi(req, "applications:write");
    const raw = await req.text();
    if (raw.length > 256 * 1024) throw new ApiError(413, "payload_too_large", "Тело больше 256 КБ");
    const idem = req.headers.get("idempotency-key");
    const hash = bodyHash(raw);
    if (idem) {
      const prev = await prisma.idempotencyRecord.findUnique({ where: { apiKeyId_key: { apiKeyId: key.id, key: idem } } });
      if (prev) {
        if (prev.bodyHash !== hash) throw new ApiError(422, "conflict", "Idempotency-Key уже использован с другим телом");
        return NextResponse.json(prev.response, { status: prev.status });
      }
    }
    let json: unknown;
    try { json = JSON.parse(raw); } catch { throw new ApiError(400, "validation_failed", "Тело должно быть JSON"); }
    const parsed = Body.safeParse(json);
    if (!parsed.success) {
      const i = parsed.error.issues[0];
      throw new ApiError(400, "validation_failed", (i.path.join(".") || "body") + ": " + i.message);
    }
    const b = parsed.data;
    if (b.external_id) {
      const ex = await prisma.application.findFirst({ where: { apiKeyId: key.id, externalId: b.external_id } });
      if (ex) return NextResponse.json({ error: { code: "application_exists", message: "external_id уже использован", id: ex.id } }, { status: 409 });
    }
    const passport = (p: { passport_series?: string; passport_number?: string }) => (p.passport_series || p.passport_number ? (p.passport_series ?? "") + (p.passport_number ?? "") : null);
    const app = await createApplication(org, {
      source: "API", apiKeyId: key.id, externalId: b.external_id ?? null,
      fullName: b.applicant.full_name, phone: b.applicant.phone, passport: passport(b.applicant), monthlyIncome: b.applicant.monthly_income ?? null,
      address: b.applicant.address ?? null, workplace: b.applicant.workplace ?? null,
      productName: b.deal.product_name ?? null,
      items: (b.deal.items ?? []).map((i) => ({ name: i.product_name, quantity: i.quantity, price: i.purchase_price, externalId: i.external_id ?? null })),
      price: b.deal.purchase_price ?? null, downPayment: b.deal.down_payment, termMonths: b.deal.months,
      tariffId: b.deal.tariff_id ?? null, markupBp: b.deal.markup_percent != null ? Math.round(b.deal.markup_percent * 100) : null,
      guarantors: (b.guarantors ?? []).map((g) => ({ fullName: g.full_name, phone: g.phone, relation: g.relation ?? null, passport: passport(g), monthlyIncome: g.monthly_income ?? null })),
      meta: b.meta ?? null,
    });
    const body = serializeApplication({ ...app, contract: null });
    if (idem) await prisma.idempotencyRecord.create({ data: { apiKeyId: key.id, key: idem, bodyHash: hash, status: 201, response: JSON.parse(JSON.stringify(body)) } }).catch(() => {});
    return NextResponse.json(body, { status: 201 });
  } catch (e) {
    return apiError(e);
  }
}

export async function GET(req: Request) {
  try {
    const { key } = await authApi(req, "applications:read");
    const url = new URL(req.url);
    const limit = Math.min(100, Math.max(1, parseInt(url.searchParams.get("limit") ?? "50", 10) || 50));
    const statuses = (url.searchParams.get("status") ?? "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean) as ApplicationStatus[];
    const cursor = url.searchParams.get("cursor");
    const list = await prisma.application.findMany({
      where: { apiKeyId: key.id, ...(statuses.length ? { status: { in: statuses } } : {}) },
      include: { contract: { select: { id: true, number: true } } },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const page = list.slice(0, limit);
    return NextResponse.json({ data: page.map(serializeApplication), next_cursor: list.length > limit ? page[page.length - 1].id : null });
  } catch (e) {
    return apiError(e);
  }
}
