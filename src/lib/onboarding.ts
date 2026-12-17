export interface OnboardingCounts { cashboxes: number; tariffs: number; requisites: number; clients: number; contracts: number; staff: number }

export interface Step { key: string; label: string; hint: string; href: string; done: boolean }

/** Чек-лист запуска: что настроить, чтобы начать работать. Шаги считаются по данным — отмечать вручную не нужно. */
export function onboardingSteps(c: OnboardingCounts): Step[] {
  return [
    { key: "cashbox", label: "Касса", hint: "куда принимать деньги: наличные, карта", href: "/cashboxes", done: c.cashboxes > 0 },
    { key: "tariff", label: "Тариф наценки", hint: "наценка подставится в договор сама", href: "/settings#tariffs", done: c.tariffs > 0 },
    { key: "requisites", label: "Реквизиты для оплаты", hint: "клиент увидит их в кабинете и напоминаниях", href: "/settings", done: c.requisites > 0 },
    { key: "client", label: "Первый клиент", hint: "или перенесите базу из Excel", href: "/clients/new", done: c.clients > 0 },
    { key: "contract", label: "Первый договор", hint: "график платежей создастся автоматически", href: "/contracts/new", done: c.contracts > 0 },
    { key: "staff", label: "Сотрудники", hint: "менеджер, кассир или взыскатель со своими правами", href: "/staff", done: c.staff > 0 },
  ];
}
