import type { ApplicationSource, ApplicationStatus, Organization } from "@prisma/client";
import { prisma } from "./db";
import { calcContract, pickStorefrontTariff, pickTariff, scoreApplication } from "./money";
import { checkBlacklist } from "./blacklist";
import { assertNotBlacklisted } from "./antifraud";
import { normalizePhone, normalizePassport } from "./normalize";
import { emitEvent } from "./webhooks";
import { todayDate } from "./dates";
import { overdueInfo } from "./money";

export interface AppItem { name: string; quantity: number; price: number; externalId?: string | null }
export interface AppGuarantor { fullName: string; phone: string; relation?: string | null; passport?: string | null; monthlyIncome?: number | null }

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
  NEW: "Новая", IN_REVIEW: "На рассмотрении", NEEDS_INFO: "Нужны данные", APPROVED: "Одобрена", REJECTED: "Отказ", CANCELLED: "Отозвана", CONTRACTED: "Оформлен договор",
};

export async function createApplication(org: Organization, a: NewApplication) {
  const items = (a.items ?? []).filter((i) => i.name && i.quantity > 0);
  if (items.length > 100) throw new Error("Не больше 100 позиций");
  const itemsTotal = items.reduce((s, i) => s + i.price * i.quantity, 0);
  const price = items.length ? itemsTotal : a.price ?? 0;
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
  let tariff = a.tariffId ? tariffs.find((t) => t.id === a.tariffId) ?? null : null;
  if (a.tariffId && !tariff) throw new Error("Тариф не найден");
  // Без явного тарифа: по API действует тариф по умолчанию (переданная наценка игнорируется),
  // в ручной заявке введённая наценка имеет приоритет.
  if (!tariff) tariff = tariffs.find((t) => t.isDefault) ?? pickTariff(tariffs, a.termMonths, price, a.downPayment);
  // Заявка с витрины: срок может быть любым (4, 6, 12, 24 или введённым вручную) — если ни один тариф не подошёл,
  // берём ближайший активный тариф, чтобы заявка не отклонялась из-за срока.
  if (!tariff && a.source === "FORM" && a.markupBp == null) tariff = pickStorefrontTariff(tariffs, a.termMonths, price, a.downPayment);
  if (!tariff && a.markupBp == null) throw new Error("Нет тарифа по умолчанию — укажите наценку");
  const useOwnMarkup = a.markupBp != null && (!tariff || (a.tariffId ? tariff.allowOverride : a.source !== "API"));
  const calc = calcContract({
    price, downPayment: a.downPayment, termMonths: a.termMonths,
    markupBp: useOwnMarkup ? a.markupBp! : tariff!.markupBp,
    period: useOwnMarkup ? "TERM" : tariff!.period, base: useOwnMarkup ? "REMAINDER" : tariff!.base, roundTo: org.roundTo,
  });
  await assertNotBlacklisted({ phone, passport: a.passport }, "Заявка не может быть принята");
  const hits = org.blacklistEnabled ? (await checkBlacklist(org.id, phone, a.passport)).filter((h) => !h.own) : [];
  const existing = await prisma.contract.findMany({ where: { orgId: org.id, status: "ACTIVE", client: { phone } }, include: { schedule: true } });
  const debt = existing.reduce((s, c) => s + overdueInfo(c.schedule, todayDate()).overdueAmount, 0);
  const sc = scoreApplication({ monthly: calc.monthly, monthlyIncome: a.monthlyIncome, downPayment: a.downPayment, price, blacklistHits: hits.length, activeDebtElsewhere: debt, guarantors: guarantors.length, minIncomeRatio: org.scoringMinIncomeRatio });
  const app = await prisma.application.create({
    data: {
      orgId: org.id, source: a.source, apiKeyId: a.apiKeyId ?? null, externalId: a.externalId ?? null,
      fullName: a.fullName.trim(), phone, passport: a.passport ? normalizePassport(a.passport) : null, monthlyIncome: a.monthlyIncome ?? null,
      address: a.address ?? null, workplace: a.workplace ?? null,
      items: items.map((i) => ({ name: i.name, quantity: i.quantity, price: i.price, externalId: i.externalId ?? null })),
      guarantors: guarantors.map((g) => ({ fullName: g.fullName, phone: g.phone, relation: g.relation ?? null, passport: g.passport ?? null, monthlyIncome: g.monthlyIncome ?? null })),
      productName: a.productName?.trim() || items.map((i) => i.name + (i.quantity > 1 ? " ×" + i.quantity : "")).join(", ") || "Товар",
      price, downPayment: a.downPayment, termMonths: a.termMonths, tariffId: useOwnMarkup ? null : tariff!.id,
      markupBp: useOwnMarkup ? a.markupBp! : tariff!.markupBp, markup: calc.markup, monthly: calc.monthly,
      score: sc.score, scoreNotes: sc.notes, note: a.note ?? null, meta: (a.meta ?? undefined) as object | undefined,
      status: hits.length ? "IN_REVIEW" : "NEW",
    },
  });
  await emitEvent(org.id, "application.created", { application_id: app.id, external_id: app.externalId, status: app.status.toLowerCase(), source: app.source.toLowerCase() });
  return app;
}

export async function setApplicationStatus(orgId: string, id: string, to: ApplicationStatus, reason?: string | null) {
  const app = await prisma.application.findFirstOrThrow({ where: { id, orgId } });
  if (app.status === "CONTRACTED") throw new Error("По заявке уже оформлен договор");
  const data: Record<string, unknown> = { status: to, reasonCode: reason ?? null };
  if (to === "APPROVED") { data.decidedAt = new Date(); data.approvalExpiresAt = new Date(Date.now() + 7 * 86400000); }
  if (to === "REJECTED" || to === "CANCELLED") data.decidedAt = new Date();
  const upd = await prisma.application.update({ where: { id: app.id }, data });
  await emitEvent(orgId, "application.status_changed", { application_id: app.id, external_id: app.externalId, from: app.status.toLowerCase(), to: to.toLowerCase(), reason_code: reason ?? null, approval_expires_at: upd.approvalExpiresAt?.toISOString() ?? null });
  return upd;
}
