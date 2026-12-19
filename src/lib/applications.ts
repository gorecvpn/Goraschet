import type { ApplicationSource, ApplicationStatus, Organization } from "@prisma/client";
import { prisma } from "./db";
import { calcContract, overdueInfo, pickStorefrontTariff, pickTariff, scoreApplication } from "./money";
import { checkBlacklist } from "./blacklist";
import { normalizePassport, normalizePhone } from "./normalize";
import { emitEvent } from "./webhooks";
import { todayDate } from "./dates";

export interface AppItem {
  name: string;
  quantity: number;
  price: number;
  externalId?: string | null;
}
export interface AppGuarantor {
  fullName: string;
  phone: string;
  relation?: string | null;
  passport?: string | null;
  monthlyIncome?: number | null;
}

export interface NewApplication {
  source: ApplicationSource;
  apiKeyId?: string | null;
  externalId?: string | null;
  fullName: string;
  phone: string;
  passport?: string | null;
  monthlyIncome?: number | null;
  address?: string | null;
  workplace?: string | null;
  productName?: string | null;
  items?: AppItem[];
  price?: number | null;
  downPayment: number;
  termMonths: number;
  tariffId?: string | null;
  markupBp?: number | null;
  guarantors?: AppGuarantor[];
  note?: string | null;
  meta?: Record<string, unknown> | null;
}

export const APP_STATUS_LABEL: Record<ApplicationStatus, string> = {
  NEW: "Новая",
  IN_REVIEW: "На рассмотрении",
  NEEDS_INFO: "Нужны данные",
  APPROVED: "Одобрена",
  REJECTED: "Отказ",
  CANCELLED: "Отозвана",
  CONTRACTED: "Оформлен договор",
};

export function clampTermMonths(n: number) {
  if (!Number.isFinite(n) || n < 1) return 6;
  return Math.min(60, Math.max(1, Math.round(n)));
}

export async function createApplication(org: Organization, a: NewApplication) {
  const items = (a.items ?? []).filter((i) => i.name && i.quantity > 0);
  if (items.length > 100) throw new Error("Не больше 100 позиций");
  const itemsTotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const price = items.length ? itemsTotal : (a.price ?? 0);
  if (items.length && a.price != null && a.price !== itemsTotal) throw new Error("Цена не совпадает с суммой позиций");
  if (price <= 0) throw new Error("Укажите цену товара");
  const phone = normalizePhone(a.phone);
  if (phone.length < 10) throw new Error("Неверный телефон");
  const guarantors = (a.guarantors ?? []).slice(0, 2).map((g) => ({ ...g, phone: normalizePhone(g.phone) }));
  for (const g of guarantors) {
    if (!g.fullName || g.phone.length < 10) throw new Error("У поручителя нужны ФИО и телефон");
    if (g.phone === phone) throw new Error("Поручитель совпадает с заявителем");
  }
  if (guarantors.length === 2 && guarantors[0].phone === guarantors[1].phone) throw new Error("Поручители совпадают");

  const tariffs = await prisma.tariff.findMany({ where: { orgId: org.id, active: true } });
  let tariff = a.tariffId ? (tariffs.find((t) => t.id === a.tariffId) ?? null) : null;
  if (a.tariffId && !tariff) throw new Error("Тариф не найден");
  if (!tariff) tariff = tariffs.find((t) => t.isDefault) ?? pickTariff(tariffs, a.termMonths, price, a.downPayment);
  if (!tariff && a.source === "FORM" && a.markupBp == null) {
    tariff = pickStorefrontTariff(tariffs, a.termMonths, price, a.downPayment);
  }
  const markupBp = a.markupBp != null ? a.markupBp : (tariff?.markupBp ?? 1500);
  const calc = calcContract({
    price,
    downPayment: a.downPayment,
    markupBp,
    period: "TERM",
    base: "REMAINDER",
    termMonths: a.termMonths,
    roundTo: org.roundTo,
  });

  const hits = await checkBlacklist(org.id, phone, a.passport);
  const existing = await prisma.contract.findMany({
    where: { orgId: org.id, status: "ACTIVE", client: { phone } },
    include: { schedule: true },
  });
  const today = todayDate();
  const activeDebtElsewhere = existing.reduce((s, c) => s + overdueInfo(c.schedule, today).overdueAmount, 0);
  const scored = scoreApplication({
    monthly: calc.monthly,
    monthlyIncome: a.monthlyIncome,
    downPayment: a.downPayment,
    price,
    blacklistHits: hits.length,
    activeDebtElsewhere,
    guarantors: guarantors.length,
    minIncomeRatio: org.scoringMinIncomeRatio,
  });

  const productName = a.productName?.trim() || items.map((i) => i.name).join(", ") || "Товар в рассрочку";
  const app = await prisma.application.create({
    data: {
      orgId: org.id,
      source: a.source,
      status: "NEW",
      apiKeyId: a.apiKeyId ?? null,
      externalId: a.externalId ?? null,
      fullName: a.fullName.trim(),
      phone,
      passport: normalizePassport(a.passport) || null,
      monthlyIncome: a.monthlyIncome ?? null,
      address: a.address?.trim() || null,
      workplace: a.workplace?.trim() || null,
      productName,
      items: items as unknown as object,
      price,
      downPayment: a.downPayment,
      termMonths: a.termMonths,
      tariffId: tariff?.id ?? null,
      markupBp,
      markup: calc.markup,
      monthly: calc.monthly,
      guarantors: guarantors as unknown as object,
      note: a.note?.trim() || null,
      meta: (a.meta ?? undefined) as unknown as object | undefined,
      score: scored.score,
      scoreNotes: scored.notes,
    },
  });

  await emitEvent(org.id, "application.created", {
    id: app.id,
    fullName: app.fullName,
    phone: app.phone,
    productName: app.productName,
    price: app.price,
    monthly: app.monthly,
    score: app.score,
    status: app.status,
  });
  return app;
}

export async function setApplicationStatus(orgId: string, id: string, status: ApplicationStatus, reasonCode?: string | null) {
  const app = await prisma.application.findFirstOrThrow({ where: { id, orgId } });
  const updated = await prisma.application.update({
    where: { id: app.id },
    data: { status, reasonCode: reasonCode?.trim() || null },
  });
  await emitEvent(orgId, "application.updated", {
    id: updated.id,
    status: updated.status,
    reasonCode: updated.reasonCode,
  });
  return updated;
}
