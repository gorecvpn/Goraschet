import { addMonths } from "./dates";

export interface BillingPlanData {
  code: string;
  name: string;
  description: string | null;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  trialDays: number;
  maxContracts: number | null;
  maxUsers: number | null;
  maxDeals: number | null;
  maxEntities: number | null;
  maxCashboxes: number | null;
  maxInvestors: number | null;
  storefront: boolean;
  api: boolean;
  autoReminders: boolean;
  featuresText: string | null;
  active: boolean;
  sortOrder: number;
}

export const BUILT_IN_PLAN_CODES = ["mini", "standard", "business", "pro", "network"] as const;

export const BUILT_IN_PLAN_DEFAULTS: BillingPlanData[] = [
  {
    code: "mini",
    name: "Мини",
    description: "Для индивидуального старта и небольшого портфеля рассрочек",
    priceMonthlyRub: 990,
    priceYearlyRub: 9900,
    trialDays: 14,
    maxContracts: 15,
    maxUsers: 0,
    maxDeals: 5,
    maxEntities: 1,
    maxCashboxes: 2,
    maxInvestors: 0,
    storefront: false,
    api: false,
    autoReminders: false,
    featuresText: "До 15 активных договоров\nДо 2 касс\nДо 5 сделок Мурабаха\nВыгрузка данных в CSV и Excel",
    active: true,
    sortOrder: 10,
  },
  {
    code: "standard",
    name: "Стандарт",
    description: "Для растущего магазина с командой и автонапоминаниями",
    priceMonthlyRub: 3990,
    priceYearlyRub: 39900,
    trialDays: 14,
    maxContracts: 85,
    maxUsers: 3,
    maxDeals: 25,
    maxEntities: 2,
    maxCashboxes: 3,
    maxInvestors: 1,
    storefront: false,
    api: false,
    autoReminders: true,
    featuresText: "До 85 активных договоров\nДо 3 сотрудников\nДо 25 сделок Мурабаха\nАвтонапоминания клиентам\n1 инвестор и до 3 касс",
    active: true,
    sortOrder: 20,
  },
  {
    code: "business",
    name: "Бизнес",
    description: "Полноценная работа с витриной, инвесторами и Биржей Мурабаха",
    priceMonthlyRub: 9990,
    priceYearlyRub: 99900,
    trialDays: 14,
    maxContracts: 300,
    maxUsers: 7,
    maxDeals: 100,
    maxEntities: 5,
    maxCashboxes: 10,
    maxInvestors: 10,
    storefront: true,
    api: false,
    autoReminders: true,
    featuresText: "До 300 активных договоров\nДо 7 сотрудников\nДо 100 сделок Мурабаха\nОнлайн-витрина заявок\nДо 10 касс и 10 инвесторов",
    active: true,
    sortOrder: 30,
  },
  {
    code: "pro",
    name: "Про",
    description: "Для крупных компаний: API, вебхуки и безлимитная команда",
    priceMonthlyRub: 19990,
    priceYearlyRub: 199900,
    trialDays: 14,
    maxContracts: 1000,
    maxUsers: null,
    maxDeals: null,
    maxEntities: null,
    maxCashboxes: null,
    maxInvestors: null,
    storefront: true,
    api: true,
    autoReminders: true,
    featuresText: "До 1 000 активных договоров\nСотрудники, кассы и инвесторы без лимита\nСделки Мурабаха без лимита\nВитрина, API и вебхуки",
    active: true,
    sortOrder: 40,
  },
  {
    code: "network",
    name: "Сеть",
    description: "Максимальный тариф для филиальных сетей и больших портфелей",
    priceMonthlyRub: 34900,
    priceYearlyRub: 349000,
    trialDays: 14,
    maxContracts: 3000,
    maxUsers: null,
    maxDeals: null,
    maxEntities: null,
    maxCashboxes: null,
    maxInvestors: null,
    storefront: true,
    api: true,
    autoReminders: true,
    featuresText: "До 3 000 активных договоров\nВсе лимиты команды, сделок и касс без ограничений\nВитрина, API, вебхуки и приоритетная поддержка",
    active: true,
    sortOrder: 50,
  },
];

export const INVOICE_STATUS_LABEL: Record<string, string> = {
  PENDING: "Ожидает оплаты",
  PAID: "Оплачен",
  CANCELED: "Отменён",
};

export const PAYMENT_METHODS = [
  "Банковский перевод",
  "СБП",
  "Карта",
  "Наличные",
  "Другое",
] as const;

export function normalizePlanCode(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function getFallbackPlanData(planCode: string | null | undefined): BillingPlanData {
  const normalized = (planCode ?? "").trim().toLowerCase();
  const mapped = normalized === "start" ? "standard" : normalized;
  const found = BUILT_IN_PLAN_DEFAULTS.find((p) => p.code === mapped);
  return found ?? BUILT_IN_PLAN_DEFAULTS.find((p) => p.code === "business")!;
}

export function formatLimitValue(limit: number | null | undefined): string {
  return limit == null ? "без лимита" : limit.toLocaleString("ru-RU");
}

export function assertOptionalLimit(current: number, limit: number | null | undefined, what: string): void {
  if (limit == null) return;
  if (current >= limit) {
    throw new Error(
      "Лимит тарифа: " + what + " — не больше " + limit.toLocaleString("ru-RU") + ". Обратитесь к администратору для смены тарифа.",
    );
  }
}

export type ComputedSubscriptionState = "active" | "expiring_soon" | "expired" | "trial" | "free";

export interface ComputedSubscriptionStatus {
  state: ComputedSubscriptionState;
  daysLeft: number | null;
  endsAt: Date | null;
  isTrial: boolean;
}

export interface SubscriptionOrgLike {
  subscriptionStatus: "TRIAL" | "ACTIVE" | "EXPIRED" | "BLOCKED" | string;
  trialEndsAt: Date;
  paidUntil: Date | null;
  billingModel?: "SUBSCRIPTION" | "SALES_PERCENT" | "HYBRID" | string;
}

const MS_PER_DAY = 86_400_000;
export const EXPIRING_SOON_DAYS = 7;

/**
 * Вычисляет состояние подписки компании для баннеров, фильтров и списка истекающих подписок.
 * expiring_soon = 0 <= daysLeft <= 7.
 */
export function computeSubscriptionStatus(
  org: SubscriptionOrgLike,
  now: Date = new Date(),
): ComputedSubscriptionStatus {
  if (org.subscriptionStatus === "BLOCKED") {
    return {
      state: "expired",
      daysLeft: 0,
      endsAt: org.paidUntil ?? org.trialEndsAt ?? null,
      isTrial: false,
    };
  }

  if (org.billingModel === "SALES_PERCENT") {
    return {
      state: "free",
      daysLeft: null,
      endsAt: null,
      isTrial: org.subscriptionStatus === "TRIAL",
    };
  }

  if (org.subscriptionStatus === "TRIAL") {
    const endsAt = org.trialEndsAt;
    if (endsAt.getTime() < now.getTime()) {
      return { state: "expired", daysLeft: 0, endsAt, isTrial: true };
    }
    const days = Math.max(0, Math.ceil((endsAt.getTime() - now.getTime()) / MS_PER_DAY));
    if (days <= EXPIRING_SOON_DAYS) {
      return { state: "expiring_soon", daysLeft: days, endsAt, isTrial: true };
    }
    return { state: "trial", daysLeft: days, endsAt, isTrial: true };
  }

  if (org.subscriptionStatus === "ACTIVE") {
    if (!org.paidUntil) {
      return { state: "active", daysLeft: null, endsAt: null, isTrial: false };
    }
    if (org.paidUntil.getTime() < now.getTime()) {
      return { state: "expired", daysLeft: 0, endsAt: org.paidUntil, isTrial: false };
    }
    const days = Math.max(0, Math.ceil((org.paidUntil.getTime() - now.getTime()) / MS_PER_DAY));
    if (days <= EXPIRING_SOON_DAYS) {
      return { state: "expiring_soon", daysLeft: days, endsAt: org.paidUntil, isTrial: false };
    }
    return { state: "active", daysLeft: days, endsAt: org.paidUntil, isTrial: false };
  }

  return {
    state: "expired",
    daysLeft: 0,
    endsAt: org.paidUntil ?? org.trialEndsAt ?? null,
    isTrial: false,
  };
}

/**
 * Продлевает дату окончания подписки от max(currentEnd, now) на periodMonths месяцев.
 */
export function computeNewSubscriptionEnd(
  currentEnd: Date | null | undefined,
  periodMonths: number,
  now: Date = new Date(),
): Date {
  const months = Math.max(1, Math.trunc(periodMonths));
  const base = currentEnd && currentEnd.getTime() > now.getTime() ? currentEnd : now;
  const baseUtcDate = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  return addMonths(baseUtcDate, months);
}

/**
 * Форматирует номер счёта вида INV-2026-0001.
 */
export function formatInvoiceNumber(year: number, seq: number): string {
  const safeSeq = Math.max(1, Math.trunc(seq));
  return "INV-" + year + "-" + String(safeSeq).padStart(4, "0");
}

/**
 * Предлагаемая сумма счёта в рублях за выбранный период.
 */
export function suggestInvoiceAmountRub(
  plan: Pick<BillingPlanData, "priceMonthlyRub" | "priceYearlyRub">,
  periodMonths: number,
): number {
  const m = Math.max(1, Math.trunc(periodMonths));
  if (m === 12 && plan.priceYearlyRub > 0) return plan.priceYearlyRub;
  return Math.max(0, plan.priceMonthlyRub * m);
}
