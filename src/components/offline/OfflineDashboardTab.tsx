"use client";

import { useMemo } from "react";
import { formatRub } from "@/lib/money";
import { formatIsoDateRu, monthIso, todayLocalIso, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineDashboardTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, navigateTab, startPaymentFor } = ctx;
  const today = todayLocalIso();
  const curMonth = monthIso(today);
  const canFinance = snapshot.permissions?.canSeeFinance ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";

  const stats = useMemo(() => {
    const activeContracts = snapshot.contracts.filter((c) => c.status === "ACTIVE");
    const overdueContracts = activeContracts
      .filter((c) => c.isOverdue)
      .sort((a, b) => b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount);
    const portfolio = activeContracts.reduce((s, c) => s + c.remainingAmount, 0);
    const overdueSum = overdueContracts.reduce((s, c) => s + c.overdueAmount, 0);
    const cashTotal = snapshot.cashboxes.reduce((s, b) => s + b.balance, 0);
    const activeClientIds = new Set(activeContracts.map((c) => c.clientId));

    const monthPayments = (snapshot.recentPayments ?? []).filter((p) => monthIso(p.date) === curMonth);
    const collectedMonth = monthPayments.reduce((s, p) => s + p.amount, 0);
    const expensesMonth = (snapshot.cashboxTransactions ?? [])
      .filter((t) => monthIso(t.date) === curMonth && t.type === "EXPENSE")
      .reduce((s, t) => s + Math.abs(t.amount), 0);

    // Expected this month from active schedules
    let expectedMonth = 0;
    const dueToday: typeof activeContracts = [];
    for (const c of activeContracts) {
      let hasToday = false;
      for (const s of c.schedule ?? []) {
        if (monthIso(s.dueDate) === curMonth) {
          expectedMonth += Math.max(0, s.amount - s.paidAmount);
        }
        if (s.dueDate === today && s.paidAmount < s.amount) {
          hasToday = true;
        }
      }
      if (hasToday || c.nextDueDate === today) dueToday.push(c);
    }

    // Estimated margin collected this month (proportional markup share of each contract)
    const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
    let marginMonth = 0;
    for (const p of monthPayments) {
      const c = contractById.get(p.contractId);
      if (c && c.totalAmount > 0) {
        const profitTotal = (c.markup ?? 0) + Math.max(0, (c.price ?? 0) - (c.purchasePrice ?? 0));
        marginMonth += Math.round((p.amount * profitTotal) / c.totalAmount);
      }
    }
    const profitMonth = marginMonth - expensesMonth;

    // 6-month forecast from active schedules
    const forecastMap = new Map<string, number>();
    const [cy, cm] = curMonth.split("-").map(Number);
    const forecastMonths: string[] = [];
    for (let i = 0; i < 6; i++) {
      const d = new Date(Date.UTC(cy, (cm - 1) + i, 1));
      const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      forecastMonths.push(key);
      forecastMap.set(key, 0);
    }
    for (const c of activeContracts) {
      for (const s of c.schedule ?? []) {
        const k = monthIso(s.dueDate);
        if (forecastMap.has(k)) {
          forecastMap.set(k, (forecastMap.get(k) ?? 0) + Math.max(0, s.amount - s.paidAmount));
        }
      }
    }
    const forecast = forecastMonths.map((m) => ({ month: m, amount: forecastMap.get(m) ?? 0 }));
    const maxForecast = Math.max(1, ...forecast.map((f) => f.amount));

    return {
      activeContracts,
      overdueContracts,
      portfolio,
      overdueSum,
      cashTotal,
      activeClientsCount: activeClientIds.size,
      collectedMonth,
      expensesMonth,
      expectedMonth,
      profitMonth,
      dueToday,
      forecast,
      maxForecast,
    };
  }, [snapshot, curMonth, today]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-emerald-50">Главная</h1>
          <p className="text-xs text-slate-500 dark:text-emerald-100/60">
            {snapshot.orgName} · {formatIsoDateRu(today)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => navigateTab("clients")} className="btn-sec px-3 py-1.5 text-xs">
            + Клиент
          </button>
          <button type="button" onClick={() => navigateTab("contracts")} className="btn-sec px-3 py-1.5 text-xs">
            + Договор
          </button>
          {snapshot.canTakePayments && (
            <button type="button" onClick={() => navigateTab("payment")} className="btn px-3 py-1.5 text-xs">
              + Оплата
            </button>
          )}
        </div>
      </div>

      {/* Primary KPI Grid matching online Dashboard */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {canFinance && (
          <button
            type="button"
            onClick={() => navigateTab("profit")}
            className="card p-4 text-left transition hover:border-emerald-300"
          >
            <div className="text-xs text-slate-500 dark:text-emerald-100/60">Прибыль за месяц</div>
            <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">
              {formatRub(stats.profitMonth)}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">Расходы: {formatRub(stats.expensesMonth)}</div>
          </button>
        )}
        <button
          type="button"
          onClick={() => navigateTab("payment")}
          className="card p-4 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Собрано за месяц</div>
          <div className="mt-1 text-lg font-bold text-slate-900 dark:text-emerald-50">
            {formatRub(stats.collectedMonth)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Ожидается: {formatRub(stats.expectedMonth)}</div>
        </button>
        <button
          type="button"
          onClick={() => navigateTab("cashboxes")}
          className="card p-4 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">В кассах</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">
            {formatRub(stats.cashTotal)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Касс: {snapshot.cashboxes.length}</div>
        </button>
        <button
          type="button"
          onClick={() => navigateTab("debtors")}
          className="card p-4 text-left transition hover:border-rose-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Просрочено</div>
          <div className="mt-1 text-lg font-bold text-rose-600 dark:text-rose-400">
            {formatRub(stats.overdueSum)}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">Должников: {stats.overdueContracts.length}</div>
        </button>
      </div>

      {/* Secondary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => navigateTab("contracts")}
          className="card p-3.5 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Портфель (остаток долга)</div>
          <div className="mt-1 text-base font-bold text-slate-900 dark:text-emerald-50">
            {formatRub(stats.portfolio)}
          </div>
          <div className="text-[11px] text-slate-400">Активных: {stats.activeContracts.length}</div>
        </button>
        <button
          type="button"
          onClick={() => navigateTab("clients")}
          className="card p-3.5 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Активных клиентов</div>
          <div className="mt-1 text-base font-bold text-slate-900 dark:text-emerald-50">
            {stats.activeClientsCount}
          </div>
          <div className="text-[11px] text-slate-400">Всего в базе: {snapshot.clients.length}</div>
        </button>
        <button
          type="button"
          onClick={() => navigateTab("today")}
          className="card p-3.5 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Платежи сегодня</div>
          <div className="mt-1 text-base font-bold text-slate-900 dark:text-emerald-50">
            {stats.dueToday.length}
          </div>
          <div className="text-[11px] text-slate-400">
            {formatRub(stats.dueToday.reduce((s, c) => s + c.nextDueAmount, 0))}
          </div>
        </button>
        <button
          type="button"
          onClick={() => navigateTab("reports")}
          className="card p-3.5 text-left transition hover:border-emerald-300"
        >
          <div className="text-xs text-slate-500 dark:text-emerald-100/60">Свободный капитал</div>
          <div className="mt-1 text-base font-bold text-emerald-700 dark:text-emerald-300">
            {formatRub(stats.cashTotal)}
          </div>
          <div className="text-[11px] text-slate-400">Отчёты и аналитика →</div>
        </button>
      </div>

      {/* 6-Month Forecast Chart */}
      <div className="card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
            Прогноз поступлений на 6 месяцев
          </h2>
          <button type="button" onClick={() => navigateTab("reports")} className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
            Подробнее →
          </button>
        </div>
        <div className="grid grid-cols-6 items-end gap-2 pt-2">
          {stats.forecast.map((f) => {
            const pct = Math.max(8, Math.round((f.amount / stats.maxForecast) * 100));
            return (
              <div key={f.month} className="flex flex-col items-center gap-1">
                <div className="text-[10px] font-medium text-slate-500 dark:text-emerald-100/60">
                  {Math.round(f.amount / 100000)}к
                </div>
                <div className="flex h-24 w-full items-end rounded-lg bg-emerald-50/70 p-1 dark:bg-emerald-950/40">
                  <div
                    className="w-full rounded-md bg-gradient-to-t from-emerald-600 to-emerald-400 transition-all"
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <div className="text-[10px] text-slate-500 dark:text-emerald-100/60">{f.month.slice(5)}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Two columns: Priority Debtors & Due Today */}
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">С кого начинать</h2>
            <button type="button" onClick={() => navigateTab("debtors")} className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              Все должники →
            </button>
          </div>
          {stats.overdueContracts.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">Просрочек нет</p>
          ) : (
            <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
              {stats.overdueContracts.slice(0, 5).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-emerald-50">
                      {c.clientName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {prefix}{c.number} · {c.productName} · <span className="text-rose-600">{c.daysOverdue} дн.</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-rose-600">{formatRub(c.overdueAmount)}</span>
                    {snapshot.canTakePayments && (
                      <button
                        type="button"
                        onClick={() => startPaymentFor(c.id, c.overdueAmount)}
                        className="btn px-2.5 py-1 text-xs"
                      >
                        Оплата
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="card p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">Платят сегодня</h2>
            <button type="button" onClick={() => navigateTab("today")} className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
              Входящие →
            </button>
          </div>
          {stats.dueToday.length === 0 ? (
            <p className="py-4 text-center text-xs text-slate-500">На сегодня платежей по графику нет</p>
          ) : (
            <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
              {stats.dueToday.slice(0, 5).map((c) => (
                <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-slate-900 dark:text-emerald-50">
                      {c.clientName}
                    </div>
                    <div className="text-xs text-slate-500">
                      {prefix}{c.number} · {c.productName}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-sm font-bold text-emerald-700 dark:text-emerald-300">
                      {formatRub(c.nextDueAmount)}
                    </span>
                    {snapshot.canTakePayments && (
                      <button
                        type="button"
                        onClick={() => startPaymentFor(c.id, c.nextDueAmount)}
                        className="btn px-2.5 py-1 text-xs"
                      >
                        Принять
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function OfflineTodayTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, startPaymentFor, navigateTab } = ctx;
  const today = todayLocalIso();
  const prefix = snapshot.org?.contractPrefix ?? "Д-";

  const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
  const dueToday = active.filter((c) => c.nextDueDate === today || (c.schedule ?? []).some((s) => s.dueDate === today && s.paidAmount < s.amount));
  const overdue = active.filter((c) => c.isOverdue).sort((a, b) => b.daysOverdue - a.daysOverdue);
  const promisesToday = (snapshot.contacts ?? []).filter((cnt) => cnt.promiseDate === today);
  const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Входящие</h1>
          <p className="text-xs text-slate-500">План на {formatIsoDateRu(today)}</p>
        </div>
        <button type="button" onClick={() => navigateTab("debtors")} className="btn-sec px-3 py-1.5 text-xs">
          Должники ({overdue.length})
        </button>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <div className="card p-3.5">
          <div className="text-xs text-slate-500">Сегодня по графику</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">
            {formatRub(dueToday.reduce((s, c) => s + c.nextDueAmount, 0))}
          </div>
          <div className="text-[11px] text-slate-400">Договоров: {dueToday.length}</div>
        </div>
        <div className="card p-3.5">
          <div className="text-xs text-slate-500">Просрочено</div>
          <div className="mt-1 text-lg font-bold text-rose-600">
            {formatRub(overdue.reduce((s, c) => s + c.overdueAmount, 0))}
          </div>
          <div className="text-[11px] text-slate-400">Договоров: {overdue.length}</div>
        </div>
        <div className="card p-3.5">
          <div className="text-xs text-slate-500">Обещания сегодня</div>
          <div className="mt-1 text-lg font-bold text-amber-600">{promisesToday.length}</div>
          <div className="text-[11px] text-slate-400">Контроль оплаты</div>
        </div>
      </div>

      <div className="card p-4">
        <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
          Платежи сегодня ({dueToday.length})
        </h2>
        {dueToday.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500">Платежей на сегодня нет</p>
        ) : (
          <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
            {dueToday.map((c) => (
              <div key={c.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0">
                  <div className="font-medium text-slate-900 dark:text-emerald-50">{c.clientName}</div>
                  <div className="text-xs text-slate-500">
                    {prefix}{c.number} · {c.productName} · {c.clientPhone}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-emerald-700 dark:text-emerald-300">{formatRub(c.nextDueAmount)}</span>
                  {snapshot.canTakePayments && (
                    <button type="button" onClick={() => startPaymentFor(c.id, c.nextDueAmount)} className="btn px-2.5 py-1 text-xs">
                      Принять
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {promisesToday.length > 0 && (
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
            Обещания оплаты на сегодня ({promisesToday.length})
          </h2>
          <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
            {promisesToday.map((p) => {
              const c = contractById.get(p.contractId);
              return (
                <div key={p.id} className="flex items-center justify-between gap-2 py-2.5">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-emerald-50">
                      {c?.clientName ?? "Договор"} {c ? `(${prefix}${c.number})` : ""}
                    </div>
                    <div className="text-xs text-slate-500">{p.text || "Обещание оплаты"}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    {p.promiseAmount ? <span className="text-sm font-bold text-amber-600">{formatRub(p.promiseAmount)}</span> : null}
                    {c && snapshot.canTakePayments && (
                      <button type="button" onClick={() => startPaymentFor(c.id, p.promiseAmount ?? c.overdueAmount)} className="btn px-2.5 py-1 text-xs">
                        Оплата
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
