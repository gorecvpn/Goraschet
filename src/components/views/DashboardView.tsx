"use client";

import { AppLink } from "@/components/AppNavigationContext";
import { Stat, Card, Money, Badge, Empty } from "@/components/ui";
import { BarChart } from "@/components/BarChart";
import { ForecastChart } from "@/components/ForecastChart";
import { WithdrawCard } from "@/components/WithdrawCard";
import { Flash } from "@/components/Flash";
import { formatRub } from "@/lib/money";
import type { WithdrawBreakdown } from "@/lib/stats";

export interface DashboardOnboardingStep {
  key: string;
  label: string;
  hint: string;
  href: string;
  done: boolean;
}

export interface DashboardSeriesItem {
  label: string;
  collected: number;
  net: number;
}

export interface DashboardForecastItem {
  key: string;
  label: string;
  expected: number;
}

export interface DashboardRiskyDebtor {
  contractId: string;
  clientId: string;
  clientName: string;
  contractNumberLabel: string;
  productName: string;
  overdueAmount: number;
  overdueDays: number;
  badge: { tone: "red" | "amber" | "slate"; text: string } | null;
}

export interface DashboardDueTodayItem {
  contractId: string;
  clientName: string;
  dueAmount: number;
}

export interface DashboardViewProps {
  flashOk?: string;
  flashErr?: string;
  todayLabel: string;
  orgName: string;
  firstName: string;
  activeCount: number;
  collectionRate: number;
  finance: boolean;
  withdraw: WithdrawBreakdown;
  netMonth: number;
  monthMargin: number;
  monthCollected: number;
  cash: number;
  overdue: number;
  debtorsCount: number;
  portfolio: number;
  activeClientsCount: number;
  expectedMonth: number;
  dueTodayCount: number;
  expMonth: number;
  series: DashboardSeriesItem[];
  forecast: DashboardForecastItem[];
  riskyDebtors: DashboardRiskyDebtor[];
  dueTodayItems: DashboardDueTodayItem[];
  onboardingSteps?: DashboardOnboardingStep[];
  hideOnboardingAction?: () => Promise<void> | void;
}

export function DashboardView({
  flashOk,
  flashErr,
  todayLabel,
  orgName,
  firstName,
  activeCount,
  collectionRate,
  finance,
  withdraw,
  netMonth,
  monthMargin,
  monthCollected,
  cash,
  overdue,
  debtorsCount,
  portfolio,
  activeClientsCount,
  expectedMonth,
  dueTodayCount,
  expMonth,
  series,
  forecast,
  riskyDebtors,
  dueTodayItems,
  onboardingSteps = [],
  hideOnboardingAction,
}: DashboardViewProps) {
  const stepsDone = onboardingSteps.filter((s) => s.done).length;

  return (
    <div>
      <Flash ok={flashOk} err={flashErr} />

      {/* Изумрудный приветственный баннер в стиле Сбера */}
      <div className="sber-banner mb-5 p-5 sm:p-7">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-emerald-200/80">
              Сегодня {todayLabel} · {orgName}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Ассаляму алейкум, {firstName}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-emerald-100/85">
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Активных договоров: {activeCount}
              </span>
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Сбор за месяц: {collectionRate}%
              </span>
            </div>
          </div>
          <div className="no-print grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap sm:gap-2">
            <AppLink href="/contracts/new" className="btn whitespace-nowrap rounded-2xl px-2 py-2.5 text-[12.5px] sm:px-5 sm:text-sm">+ Договор</AppLink>
            <AppLink
              href="/payments/new"
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/12 whitespace-nowrap px-2 py-2.5 text-[12.5px] sm:px-5 sm:text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Оплата
            </AppLink>
            <AppLink
              href="/clients/new"
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/10 whitespace-nowrap px-2 py-2.5 text-[12.5px] sm:px-4 sm:text-sm font-semibold text-white/95 backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Клиент
            </AppLink>
          </div>
        </div>
      </div>

      {onboardingSteps.length > 0 && stepsDone < onboardingSteps.length && (
        <div className="card mb-5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="font-bold text-[#0d2118] dark:text-white">Запуск: готово {stepsDone} из {onboardingSteps.length}</h2>
            {hideOnboardingAction && (
              <form action={hideOnboardingAction}><button className="muted text-xs hover:underline">скрыть</button></form>
            )}
          </div>
          <div className="mb-3.5 h-2 overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: (stepsDone * 100) / onboardingSteps.length + "%",
                background: "linear-gradient(90deg, #21a038 0%, #19b965 55%, #12b5a6 100%)",
              }}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {onboardingSteps.map((s) => (
              <AppLink
                key={s.key}
                href={s.href}
                className={
                  "flex items-start gap-2.5 rounded-2xl border p-3 text-sm transition " +
                  (s.done
                    ? "border-emerald-200 bg-[#ecfdf3] dark:border-emerald-900 dark:bg-emerald-950/35"
                    : "border-[#0f2d1e]/[0.08] hover:border-emerald-300 hover:bg-[#f5fdf8] dark:border-emerald-400/12 dark:hover:bg-emerald-950/30")
                }
              >
                <span className={"mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold " + (s.done ? "bg-[#19b965] text-white" : "border border-slate-300 dark:border-emerald-700")}>
                  {s.done ? "✓" : ""}
                </span>
                <span>
                  <span className="font-semibold">{s.label}</span>
                  <span className="muted block text-xs">{s.hint}</span>
                </span>
              </AppLink>
            ))}
          </div>
        </div>
      )}

      {finance && <WithdrawCard breakdown={withdraw} href="/profit" className="mb-5" />}

      <div className="stagger grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {finance ? (
          <Stat accent="mint" label="Прибыль за месяц" value={<Money v={netMonth} />} tone={netMonth >= 0 ? "good" : "bad"} hint={"маржа " + formatRub(monthMargin) + " − инвесторы − расходы"} href="/profit" />
        ) : (
          <Stat accent="mint" label="Собрано за месяц" value={<Money v={monthCollected} />} tone="good" />
        )}
        <Stat accent="sky" label="В кассах" value={<Money v={cash} />} hint={finance ? withdraw.summaryLine : undefined} href="/cashboxes" />
        <Stat accent="peach" label="Просрочено" value={<Money v={overdue} />} tone={overdue ? "bad" : "default"} hint={debtorsCount + " должник(ов)"} href="/debtors" />
        <Stat accent="lavender" label="Портфель (остаток долга)" value={<Money v={portfolio} />} hint={activeCount + " активных договоров"} href="/contracts" />
        {finance ? (
          <Stat label="Собрано за месяц" value={<Money v={monthCollected} />} tone="good" href="/payments" />
        ) : (
          <Stat label="Активных клиентов" value={activeClientsCount} hint={activeCount + " договоров в работе"} href="/clients" />
        )}
        <Stat label="Ожидается в этом месяце" value={<Money v={expectedMonth} />} hint={"по графику оплачено " + collectionRate + "%"} />
        <Stat label="Платежи сегодня" value={dueTodayCount} hint="клиентов должны заплатить" href="/debtors?tab=today" />
        <Stat label="Расходы за месяц" value={<Money v={expMonth} />} href="/cashboxes" />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Поступления и прибыль по месяцам" className="lg:col-span-2">
          <BarChart
            data={series.map((s) => ({ label: s.label, values: finance ? [s.collected, s.net] : [s.collected] }))}
            series={finance ? [{ name: "Собрано", color: "#19b965" }, { name: "Прибыль", color: "#6366f1" }] : [{ name: "Собрано", color: "#19b965" }]}
          />
        </Card>
        <Card title="Прогноз поступлений на 6 месяцев">
          <ForecastChart items={forecast} />
        </Card>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title="С кого начинать" actions={<AppLink href="/debtors?tab=call" className="link text-sm">Связаться сегодня →</AppLink>}>
          {riskyDebtors.length === 0 ? <Empty>Просрочек нет — все платят по графику</Empty> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {riskyDebtors.slice(0, 5).map((d) => (
                <li key={d.contractId} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <AppLink href={"/clients/" + d.clientId} className="block truncate font-semibold hover:text-[#158f48]">
                      {d.clientName}
                    </AppLink>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <AppLink href={"/contracts/" + d.contractId} className="muted hover:text-[#158f48]">
                        {d.contractNumberLabel} · {d.productName}
                      </AppLink>
                      {d.badge && <Badge tone={d.badge.tone}>{d.badge.text}</Badge>}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money v={d.overdueAmount} className="font-bold text-rose-600 dark:text-rose-400" />
                    <div className="mt-0.5"><Badge tone={d.overdueDays > 30 ? "red" : "amber"}>{d.overdueDays} дн.</Badge></div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Платят сегодня" actions={<AppLink href="/debtors?tab=today" className="link text-sm">Все →</AppLink>}>
          {dueTodayItems.length === 0 ? <Empty>Сегодня платежей по графику нет</Empty> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {dueTodayItems.slice(0, 8).map((it) => (
                <li key={it.contractId} className="flex items-center justify-between py-2.5 text-sm">
                  <AppLink href={"/contracts/" + it.contractId} className="font-semibold hover:text-[#158f48]">{it.clientName}</AppLink>
                  <Money v={it.dueAmount} className="font-semibold" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
