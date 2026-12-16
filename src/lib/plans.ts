// Тарифные планы платформы: ограничения по активным договорам, сотрудникам, кассам и инвесторам.
// Оплата не интегрирована — план и срок подписки меняет администратор платформы.
export type PlanId = "mini" | "standard" | "business" | "pro" | "network";

export interface Plan {
  id: PlanId;
  name: string;
  priceRub: number;
  contracts: number;
  staff: number; // сотрудники кроме владельца
  cashboxes: number;
  investors: number;
  storefront: boolean;
  api: boolean;
  autoReminders: boolean;
}

const INF = 1_000_000;

export const PLANS: Record<PlanId, Plan> = {
  mini: { id: "mini", name: "Мини", priceRub: 990, contracts: 15, staff: 0, cashboxes: 2, investors: 0, storefront: false, api: false, autoReminders: false },
  standard: { id: "standard", name: "Стандарт", priceRub: 3990, contracts: 85, staff: 3, cashboxes: 3, investors: 1, storefront: false, api: false, autoReminders: true },
  business: { id: "business", name: "Бизнес", priceRub: 9990, contracts: 300, staff: 7, cashboxes: 10, investors: 10, storefront: true, api: false, autoReminders: true },
  pro: { id: "pro", name: "Про", priceRub: 19990, contracts: 1000, staff: INF, cashboxes: INF, investors: INF, storefront: true, api: true, autoReminders: true },
  network: { id: "network", name: "Сеть", priceRub: 34900, contracts: 3000, staff: INF, cashboxes: INF, investors: INF, storefront: true, api: true, autoReminders: true },
};

export function getPlan(id: string | null | undefined): Plan {
  return PLANS[(id as PlanId) ?? "business"] ?? PLANS.business;
}

export function limitText(n: number) {
  return n >= INF ? "без лимита" : String(n);
}

export function assertLimit(current: number, limit: number, what: string) {
  if (current >= limit) throw new Error("Лимит тарифа: " + what + " — не больше " + limitText(limit) + ". Перейдите на тариф выше.");
}
