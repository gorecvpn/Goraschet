export interface OnboardingCounts { cashboxes: number; tariffs: number; clients: number; contracts: number }

export interface Step { key: string; label: string; hint: string; href: string; done: boolean }

/** Чек-лист запуска: что настроить, чтобы начать работать. Шаги считаются по данным — отмечать вручную не нужно. */
export function onboardingSteps(c: OnboardingCounts): Step[] {
  return [
    { key: "cashbox", label: "Касса", hint: "куда принимать деньги: наличные, карта", href: "/cashboxes", done: c.cashboxes > 0 },
    { key: "tariff", label: "Тариф наценки", hint: "наценка подставится в договор сама", href: "/settings#tariffs", done: c.tariffs > 0 },
    { key: "client", label: "Первый клиент", hint: "или перенесите базу из Excel", href: "/clients/new", done: c.clients > 0 },
    { key: "contract", label: "Первый договор", hint: "график платежей создастся автоматически", href: "/contracts/new", done: c.contracts > 0 },
  ];
}
