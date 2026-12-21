"use client";

import { useMemo } from "react";
import { formatRub } from "@/lib/money";
import { BarChart } from "@/components/BarChart";
import { ForecastChart } from "@/components/ForecastChart";
import { Badge, Card, Empty, Money } from "@/components/ui";
import {
  formatIsoDateRu,
  monthIso,
  monthLabelRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

function OfflineStat({
  label,
  value,
  hint,
  tone = "default",
  accent,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "good" | "bad" | "warn";
  accent?: "mint" | "sky" | "lavender" | "peach";
  onClick?: () => void;
}) {
  const toneCls =
    tone === "good"
      ? "text-[#148f47] dark:text-emerald-400"
      : tone === "bad"
        ? "text-rose-600 dark:text-rose-400"
        : tone === "warn"
          ? "text-amber-600 dark:text-amber-400"
          : "text-[#0f241b] dark:text-white";
  const bg = accent ? " sber-pastel-" + accent : "";
  const inner = (
    <div className={"card group h-full text-left" + bg + (onClick ? " card-hover cursor-pointer" : "")}>
      <div className="flex items-start justify-between gap-2">
        <div className="muted text-xs font-medium">{label}</div>
        {onClick && (
          <span
            className="text-xs font-semibold text-emerald-600/70 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-emerald-600 dark:text-emerald-400/70"
            aria-hidden
          >
            →
          </span>
        )}
      </div>
      <div className={"mt-1.5 text-lg font-bold tracking-tight tabular-nums sm:text-2xl " + toneCls}>
        {value}
      </div>
      {hint && <div className="muted mt-1.5 text-xs leading-snug">{hint}</div>}
    </div>
  );
  return onClick ? (
    <button type="button" onClick={onClick} className="block w-full text-left">
      {inner}
    </button>
  ) : (
    inner
  );
}

export function OfflineDashboardTab({ ctx }: { ctx: OfflineViewCtx }) {
  const {
    snapshot,
    navigateTab,
    openClientDetail,
    openContractDetail,
    openContractWithPrefill,
    openNewClientForm,
    openNewPaymentForm,
  } = ctx;
  const today = todayLocalIso();
  const curMonth = monthIso(today);
  const finance = snapshot.permissions?.canSeeFinance ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const firstName = (snapshot.user?.name || snapshot.org?.signerName || "").trim().split(" ")[0] || "Коллега";

  const stats = useMemo(() => {
    const activeContracts = snapshot.contracts.filter((c) => c.status === "ACTIVE");
    const overdueContracts = activeContracts
      .filter((c) => c.isOverdue)
      .sort((a, b) => b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount);
    const portfolio = activeContracts.reduce((s, c) => s + c.remainingAmount, 0);
    const overdueSum = overdueContracts.reduce((s, c) => s + c.overdueAmount, 0);
    const cashTotal = snapshot.cashboxes.reduce((s, b) => s + b.balance, 0);
    const supplierDebt = (snapshot.suppliers ?? []).reduce((s, sup) => s + Math.max(0, sup.debt), 0);
    const investorPayoutsDue = 0;
    const freeCash = cashTotal - supplierDebt - investorPayoutsDue;
    const availableToWithdraw = Math.max(0, freeCash);
    const summaryLine = `В кассах ${formatRub(cashTotal)} · поставщикам −${formatRub(supplierDebt)} · инвесторам −${formatRub(investorPayoutsDue)}`;

    const activeClientIds = new Set(activeContracts.map((c) => c.clientId));

    const monthPayments = (snapshot.recentPayments ?? []).filter((p) => monthIso(p.date) === curMonth);
    const collectedMonth = monthPayments.reduce((s, p) => s + p.amount, 0);
    const expensesMonth = (snapshot.cashboxTransactions ?? [])
      .filter((t) => monthIso(t.date) === curMonth && t.type === "EXPENSE")
      .reduce((s, t) => s + Math.abs(t.amount), 0);

    let expectedMonth = 0;
    let paidThisMonthSchedule = 0;
    const dueToday: typeof activeContracts = [];
    for (const c of activeContracts) {
      let hasToday = false;
      for (const s of c.schedule ?? []) {
        if (monthIso(s.dueDate) === curMonth) {
          expectedMonth += s.amount;
          paidThisMonthSchedule += Math.min(s.amount, s.paidAmount);
        }
        if (s.dueDate === today && s.paidAmount < s.amount) {
          hasToday = true;
        }
      }
      if (hasToday || c.nextDueDate === today) dueToday.push(c);
    }
    const collectionRate = expectedMonth > 0 ? Math.min(100, Math.round((paidThisMonthSchedule * 100) / expectedMonth)) : 0;

    const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
    let marginMonth = 0;
    for (const p of monthPayments) {
      const c = contractById.get(p.contractId);
      if (c && c.totalAmount > 0) {
        const profitTotal = (c.markup ?? 0) + Math.max(0, (c.price ?? 0) - (c.purchasePrice ?? 0));
        marginMonth += Math.round((p.amount * profitTotal) / c.totalAmount);
      }
    }
    const netMonth = marginMonth - expensesMonth;

    // 12-month series (from server snapshot or computed locally)
    let series = snapshot.monthlySeries ?? [];
    if (series.length === 0) {
      const [cy, cm] = curMonth.split("-").map(Number);
      const keys: string[] = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date(Date.UTC(cy, cm - 1 - i, 1));
        keys.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
      }
      const map = new Map(keys.map((k) => [k, { collected: 0, margin: 0, expenses: 0 }]));
      for (const p of snapshot.recentPayments ?? []) {
        const k = monthIso(p.date);
        const b = map.get(k);
        if (b) {
          b.collected += p.amount;
          const c = contractById.get(p.contractId);
          if (c && c.totalAmount > 0) {
            const profitTotal = (c.markup ?? 0) + Math.max(0, (c.price ?? 0) - (c.purchasePrice ?? 0));
            b.margin += Math.round((p.amount * profitTotal) / c.totalAmount);
          }
        }
      }
      for (const t of snapshot.cashboxTransactions ?? []) {
        if (t.type !== "EXPENSE") continue;
        const b = map.get(monthIso(t.date));
        if (b) b.expenses += Math.abs(t.amount);
      }
      series = keys.map((k) => {
        const b = map.get(k)!;
        return { key: k, label: monthLabelRu(k), collected: b.collected, net: b.margin - b.expenses };
      });
    }

    // 6-month forecast from active schedules
    const [cy, cm] = curMonth.split("-").map(Number);
    const forecastKeys: string[] = [];
    const forecastMap = new Map<string, number>();
    for (let i = 0; i < 6; i++) {
      const d = new Date(Date.UTC(cy, cm - 1 + i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      forecastKeys.push(key);
      forecastMap.set(key, 0);
    }
    for (const c of activeContracts) {
      for (const s of c.schedule ?? []) {
        const rem = Math.max(0, s.amount - s.paidAmount);
        if (rem <= 0) continue;
        const k = monthIso(s.dueDate);
        if (k < curMonth) {
          forecastMap.set(curMonth, (forecastMap.get(curMonth) ?? 0) + rem);
        } else if (forecastMap.has(k)) {
          forecastMap.set(k, (forecastMap.get(k) ?? 0) + rem);
        }
      }
    }
    const forecastItems = forecastKeys.map((key) => ({
      key,
      label: monthLabelRu(key),
      expected: forecastMap.get(key) ?? 0,
    }));

    return {
      activeContracts,
      overdueContracts,
      portfolio,
      overdueSum,
      cashTotal,
      supplierDebt,
      investorPayoutsDue,
      availableToWithdraw,
      summaryLine,
      activeClientsCount: activeClientIds.size,
      collectedMonth,
      expensesMonth,
      expectedMonth,
      collectionRate,
      marginMonth,
      netMonth,
      dueToday,
      series,
      forecastItems,
    };
  }, [snapshot, curMonth, today]);

  return (
    <div>
      {/* Изумрудный приветственный баннер в стиле Сбера */}
      <div className="sber-banner mb-5 p-5 sm:p-7">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-emerald-200/80">
              Сегодня {formatIsoDateRu(today)} · {snapshot.orgName}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Ассаляму алейкум, {firstName}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-emerald-100/85">
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Активных договоров: {stats.activeContracts.length}
              </span>
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Сбор за месяц: {stats.collectionRate}%
              </span>
            </div>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => openContractWithPrefill({})}
              className="btn rounded-2xl px-5 py-2.5"
            >
              + Договор
            </button>
            <button
              type="button"
              onClick={() => openNewPaymentForm()}
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/12 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Оплата
            </button>
            <button
              type="button"
              onClick={() => openNewClientForm()}
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white/95 backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Клиент
            </button>
          </div>
        </div>
      </div>

      {/* Свободный капитал (matching WithdrawCard.tsx) */}
      {finance && (
        <div className="card relative mb-5 overflow-hidden border-emerald-200/80 bg-gradient-to-br from-[#f2fcf6] via-white to-[#eefaf7] dark:border-emerald-400/20 dark:from-[#12261e] dark:via-[#121f1a] dark:to-[#10221f]">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <span className="inline-flex h-2 w-2 rounded-full bg-[#19b965]" />
                <span className="text-xs font-bold uppercase tracking-wider text-[#148f47] dark:text-emerald-300">
                  Свободный капитал
                </span>
              </div>
              <div className="mt-1.5 text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
                <Money v={stats.availableToWithdraw} />
              </div>
              <p className="muted mt-1 text-xs">{stats.summaryLine}</p>
            </div>
            <button
              type="button"
              onClick={() => navigateTab("profit")}
              className="btn-sec btn-sm rounded-full"
            >
              Подробнее →
            </button>
          </div>

          <div className="mt-4 grid gap-2 rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/75 p-3 text-xs sm:grid-cols-3 dark:border-emerald-400/12 dark:bg-[#0d1914]/60">
            <div className="flex items-center justify-between sm:block">
              <div className="muted">В кассах</div>
              <div className="mt-0.5 font-bold text-[#0d2118] dark:text-white">
                <Money v={stats.cashTotal} />
              </div>
            </div>
            <div className="flex items-center justify-between sm:block">
              <div className="muted">Долг поставщикам</div>
              <div
                className={
                  "mt-0.5 font-bold " +
                  (stats.supplierDebt > 0
                    ? "text-amber-700 dark:text-amber-400"
                    : "text-[#0d2118] dark:text-white")
                }
              >
                {stats.supplierDebt > 0 ? "−" : ""}
                <Money v={stats.supplierDebt} />
              </div>
            </div>
            <div className="flex items-center justify-between sm:block">
              <div className="muted">Инвесторам</div>
              <div
                className={
                  "mt-0.5 font-bold " +
                  (stats.investorPayoutsDue > 0
                    ? "text-sky-700 dark:text-sky-400"
                    : "text-[#0d2118] dark:text-white")
                }
              >
                {stats.investorPayoutsDue > 0 ? "−" : ""}
                <Money v={stats.investorPayoutsDue} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 8 KPI плиток 2x4 (matching /dashboard) */}
      <div className="stagger grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {finance ? (
          <OfflineStat
            accent="mint"
            label="Прибыль за месяц"
            value={<Money v={stats.netMonth} />}
            tone={stats.netMonth >= 0 ? "good" : "bad"}
            hint={"маржа " + formatRub(stats.marginMonth) + " − инвесторы − расходы"}
            onClick={() => navigateTab("profit")}
          />
        ) : (
          <OfflineStat
            accent="mint"
            label="Собрано за месяц"
            value={<Money v={stats.collectedMonth} />}
            tone="good"
            onClick={() => navigateTab("payment")}
          />
        )}
        <OfflineStat
          accent="sky"
          label="В кассах"
          value={<Money v={stats.cashTotal} />}
          hint={finance ? stats.summaryLine : undefined}
          onClick={() => navigateTab("cashboxes")}
        />
        <OfflineStat
          accent="peach"
          label="Просрочено"
          value={<Money v={stats.overdueSum} />}
          tone={stats.overdueSum ? "bad" : "default"}
          hint={stats.overdueContracts.length + " должник(ов)"}
          onClick={() => navigateTab("debtors")}
        />
        <OfflineStat
          accent="lavender"
          label="Портфель (остаток долга)"
          value={<Money v={stats.portfolio} />}
          hint={stats.activeContracts.length + " активных договоров"}
          onClick={() => navigateTab("contracts")}
        />
        {finance ? (
          <OfflineStat
            label="Собрано за месяц"
            value={<Money v={stats.collectedMonth} />}
            tone="good"
            onClick={() => navigateTab("payment")}
          />
        ) : (
          <OfflineStat
            label="Активных клиентов"
            value={stats.activeClientsCount}
            hint={stats.activeContracts.length + " договоров в работе"}
            onClick={() => navigateTab("clients")}
          />
        )}
        <OfflineStat
          label="Ожидается в этом месяце"
          value={<Money v={stats.expectedMonth} />}
          hint={"по графику оплачено " + stats.collectionRate + "%"}
        />
        <OfflineStat
          label="Платежи сегодня"
          value={stats.dueToday.length}
          hint="клиентов должны заплатить"
          onClick={() => navigateTab("today")}
        />
        <OfflineStat
          label="Расходы за месяц"
          value={<Money v={stats.expensesMonth} />}
          onClick={() => navigateTab("cashboxes")}
        />
      </div>

      {/* Графики: 12 месяцев + Прогноз на 6 месяцев */}
      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Поступления и прибыль по месяцам" className="lg:col-span-2">
          <BarChart
            data={stats.series.map((s) => ({
              label: s.label,
              values: finance ? [s.collected, s.net] : [s.collected],
            }))}
            series={
              finance
                ? [
                    { name: "Собрано", color: "#19b965" },
                    { name: "Прибыль", color: "#6366f1" },
                  ]
                : [{ name: "Собрано", color: "#19b965" }]
            }
          />
        </Card>
        <Card title="Прогноз поступлений на 6 месяцев">
          <ForecastChart items={stats.forecastItems} />
        </Card>
      </div>

      {/* С кого начинать + Платят сегодня */}
      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card
          title="С кого начинать"
          actions={
            <button type="button" onClick={() => navigateTab("debtors")} className="link text-sm">
              Связаться сегодня →
            </button>
          }
        >
          {stats.overdueContracts.length === 0 ? (
            <Empty>Просрочек нет — все платят по графику</Empty>
          ) : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {stats.overdueContracts.slice(0, 5).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => openClientDetail(c.clientId)}
                      className="block truncate text-left font-semibold hover:text-[#158f48]"
                    >
                      {c.clientName}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <button
                        type="button"
                        onClick={() => openContractDetail(c.id)}
                        className="muted hover:text-[#158f48]"
                      >
                        {prefix}
                        {c.number} · {c.productName}
                      </button>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money v={c.overdueAmount} className="font-bold text-rose-600 dark:text-rose-400" />
                    <div className="mt-0.5">
                      <Badge tone={c.daysOverdue > 30 ? "red" : "amber"}>{c.daysOverdue} дн.</Badge>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Платят сегодня"
          actions={
            <button type="button" onClick={() => navigateTab("today")} className="link text-sm">
              Все →
            </button>
          }
        >
          {stats.dueToday.length === 0 ? (
            <Empty>Сегодня платежей по графику нет</Empty>
          ) : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {stats.dueToday.slice(0, 8).map((c) => (
                <li key={c.id} className="flex items-center justify-between py-2.5 text-sm">
                  <button
                    type="button"
                    onClick={() => openContractDetail(c.id)}
                    className="truncate text-left font-semibold hover:text-[#158f48]"
                  >
                    {c.clientName}
                  </button>
                  <Money v={c.nextDueAmount} className="font-semibold" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

export function OfflineTodayTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, startPaymentFor, navigateTab, openContractDetail } = ctx;
  const today = todayLocalIso();
  const prefix = snapshot.org?.contractPrefix ?? "Д-";

  const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
  const dueToday = active.filter(
    (c) =>
      c.nextDueDate === today ||
      (c.schedule ?? []).some((s) => s.dueDate === today && s.paidAmount < s.amount),
  );
  const overdue = active.filter((c) => c.isOverdue).sort((a, b) => b.daysOverdue - a.daysOverdue);
  const promisesToday = (snapshot.contacts ?? []).filter((cnt) => cnt.promiseDate === today);
  const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));

  return (
    <div className="space-y-4">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-3xl">
            Входящие
          </h1>
          <div className="muted mt-1 text-sm">План на {formatIsoDateRu(today)}</div>
        </div>
        <button type="button" onClick={() => navigateTab("debtors")} className="btn-sec btn-sm rounded-full px-4">
          Должники ({overdue.length})
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="card">
          <div className="muted text-xs font-medium">Сегодня по графику</div>
          <div className="mt-1.5 text-lg font-bold text-[#148f47] dark:text-emerald-400">
            <Money v={dueToday.reduce((s, c) => s + c.nextDueAmount, 0)} />
          </div>
          <div className="muted mt-1 text-xs">Договоров: {dueToday.length}</div>
        </div>
        <div className="card">
          <div className="muted text-xs font-medium">Просрочено</div>
          <div className="mt-1.5 text-lg font-bold text-rose-600 dark:text-rose-400">
            <Money v={overdue.reduce((s, c) => s + c.overdueAmount, 0)} />
          </div>
          <div className="muted mt-1 text-xs">Договоров: {overdue.length}</div>
        </div>
        <div className="card">
          <div className="muted text-xs font-medium">Обещания сегодня</div>
          <div className="mt-1.5 text-lg font-bold text-amber-600 dark:text-amber-400">{promisesToday.length}</div>
          <div className="muted mt-1 text-xs">Контроль оплаты</div>
        </div>
      </div>

      <Card title={`Платежи сегодня (${dueToday.length})`}>
        {dueToday.length === 0 ? (
          <Empty>Сегодня платежей по графику нет</Empty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {dueToday.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                <button type="button" onClick={() => openContractDetail(c.id)} className="min-w-0 text-left">
                  <div className="font-semibold text-[#0d2118] dark:text-white">{c.clientName}</div>
                  <div className="muted text-xs">
                    {prefix}
                    {c.number} · {c.productName} · {c.clientPhone}
                  </div>
                </button>
                <div className="flex shrink-0 items-center gap-2">
                  <Money v={c.nextDueAmount} className="font-bold text-[#148f47] dark:text-emerald-400" />
                  {snapshot.canTakePayments && (
                    <button
                      type="button"
                      onClick={() => startPaymentFor(c.id, c.nextDueAmount)}
                      className="btn btn-sm rounded-full"
                    >
                      Принять
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {promisesToday.length > 0 && (
        <Card title={`Обещания оплаты на сегодня (${promisesToday.length})`}>
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {promisesToday.map((p) => {
              const c = contractById.get(p.contractId);
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                      {c?.clientName ?? "Договор"} {c ? `(${prefix}${c.number})` : ""}
                    </div>
                    <div className="muted text-xs">{p.text || "Обещание оплаты"}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {p.promiseAmount ? (
                      <Money v={p.promiseAmount} className="text-sm font-bold text-amber-600" />
                    ) : null}
                    {c && snapshot.canTakePayments && (
                      <button
                        type="button"
                        onClick={() => startPaymentFor(c.id, p.promiseAmount ?? c.overdueAmount)}
                        className="btn btn-sm rounded-full"
                      >
                        Оплата
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
