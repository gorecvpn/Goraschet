import { prisma } from "./db";
import {
  BUILT_IN_PLAN_DEFAULTS,
  formatInvoiceNumber,
  getFallbackPlanData,
  type BillingPlanData,
} from "./billingPure";

export * from "./billingPure";

/**
 * Гарантирует, что встроенные тарифные планы существуют в таблице BillingPlan.
 * Существующие (отредактированные админом) тарифы никогда не перезаписываются.
 */
export async function ensureDefaultBillingPlans(): Promise<void> {
  const existing = await prisma.billingPlan.findMany({ select: { code: true } });
  const existingCodes = new Set(existing.map((p) => p.code.toLowerCase()));
  const missing = BUILT_IN_PLAN_DEFAULTS.filter((p) => !existingCodes.has(p.code));
  if (missing.length === 0) return;

  await prisma.billingPlan.createMany({
    data: missing.map((p) => ({
      code: p.code,
      name: p.name,
      description: p.description,
      priceMonthlyRub: p.priceMonthlyRub,
      priceYearlyRub: p.priceYearlyRub,
      trialDays: p.trialDays,
      maxContracts: p.maxContracts,
      maxUsers: p.maxUsers,
      maxDeals: p.maxDeals,
      maxEntities: p.maxEntities,
      maxCashboxes: p.maxCashboxes,
      maxInvestors: p.maxInvestors,
      storefront: p.storefront,
      api: p.api,
      autoReminders: p.autoReminders,
      featuresText: p.featuresText,
      active: p.active,
      sortOrder: p.sortOrder,
    })),
    skipDuplicates: true,
  });
}

export async function getBillingPlans(opts: { includeInactive?: boolean } = {}) {
  await ensureDefaultBillingPlans();
  return prisma.billingPlan.findMany({
    where: opts.includeInactive ? undefined : { active: true },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
  });
}

export async function getPlanMap(): Promise<Map<string, BillingPlanData>> {
  const plans = await getBillingPlans({ includeInactive: true });
  const map = new Map<string, BillingPlanData>();
  for (const p of plans) {
    map.set(p.code.toLowerCase(), p);
  }
  return map;
}

export async function getPlanLimits(planCode: string | null | undefined): Promise<BillingPlanData> {
  const raw = (planCode ?? "").trim().toLowerCase();
  const lookup = raw === "start" ? "standard" : raw || "business";
  try {
    const found = await prisma.billingPlan.findUnique({ where: { code: lookup } });
    if (found) return found;
    if (raw && raw !== lookup) {
      const exact = await prisma.billingPlan.findUnique({ where: { code: raw } });
      if (exact) return exact;
    }
  } catch {
    // Fallback to built-in defaults if DB table is not migrated yet
  }
  return getFallbackPlanData(planCode);
}

export async function generateNextInvoiceNumber(now: Date = new Date()): Promise<string> {
  const year = now.getUTCFullYear();
  const prefix = "INV-" + year + "-";
  const latest = await prisma.subscriptionInvoice.findFirst({
    where: { number: { startsWith: prefix } },
    orderBy: { number: "desc" },
    select: { number: true },
  });
  let seq = 1;
  if (latest) {
    const tail = latest.number.slice(prefix.length);
    const parsed = parseInt(tail, 10);
    if (Number.isFinite(parsed) && parsed > 0) seq = parsed + 1;
  }
  return formatInvoiceNumber(year, seq);
}
