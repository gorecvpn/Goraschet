"use client";

import { useMemo } from "react";
import { Card, Empty, Money } from "@/components/ui";
import { DashboardView } from "@/components/views/DashboardView";
import { buildDashboardViewPropsFromSnapshot } from "@/lib/offlineViewAdapters";
import {
  formatIsoDateRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

export function OfflineDashboardTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot } = ctx;
  const today = todayLocalIso();
  const props = useMemo(
    () => buildDashboardViewPropsFromSnapshot(snapshot, today),
    [snapshot, today],
  );
  return <DashboardView {...props} />;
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

