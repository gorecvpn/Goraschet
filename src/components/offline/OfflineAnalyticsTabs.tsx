"use client";

import { useMemo, useState } from "react";
import { formatRub } from "@/lib/money";
import { monthIso, todayLocalIso, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineProfitTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot } = ctx;
  const [selectedMonth, setSelectedMonth] = useState(monthIso(todayLocalIso()));

  const data = useMemo(() => {
    const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
    const payments = (snapshot.recentPayments ?? []).filter((p) => monthIso(p.date) === selectedMonth);
    const txs = (snapshot.cashboxTransactions ?? []).filter((t) => monthIso(t.date) === selectedMonth);

    const revenue = payments.reduce((s, p) => s + p.amount, 0);
    let margin = 0;
    let investorShare = 0;
    const invById = new Map((snapshot.investors ?? []).map((i) => [i.id, i]));

    for (const p of payments) {
      const c = contractById.get(p.contractId);
      if (!c || c.totalAmount <= 0) continue;
      const totalProfit = (c.markup ?? 0) + Math.max(0, (c.price ?? 0) - (c.purchasePrice ?? 0));
      const pMargin = Math.round((p.amount * totalProfit) / c.totalAmount);
      margin += pMargin;
      if (c.investorId) {
        const inv = invById.get(c.investorId);
        if (inv) investorShare += Math.round((pMargin * inv.profitShareBp) / 10000);
      }
    }

    const expenses = txs.filter((t) => t.type === "EXPENSE").reduce((s, t) => s + Math.abs(t.amount), 0);
    const netProfit = margin - investorShare - expenses;
    return { revenue, margin, investorShare, expenses, netProfit, paymentsCount: payments.length };
  }, [snapshot, selectedMonth]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Прибыль</h1>
          <p className="text-xs text-slate-500">Маржа из полученных оплат минус доля инвесторов и расходы</p>
        </div>
        <input
          type="month"
          value={selectedMonth}
          onChange={(e) => setSelectedMonth(e.target.value)}
          className="input w-auto"
        />
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <div className="card p-4">
          <div className="text-xs text-slate-500">Собрано</div>
          <div className="mt-1 text-lg font-bold text-slate-900 dark:text-emerald-50">{formatRub(data.revenue)}</div>
          <div className="text-[11px] text-slate-400">Оплат: {data.paymentsCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Валовая маржа</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{formatRub(data.margin)}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Доля инвесторов</div>
          <div className="mt-1 text-lg font-bold text-amber-600">{formatRub(data.investorShare)}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Расходы</div>
          <div className="mt-1 text-lg font-bold text-rose-600">{formatRub(data.expenses)}</div>
        </div>
        <div className="card p-4 col-span-2 lg:col-span-1">
          <div className="text-xs text-slate-500">Чистая прибыль</div>
          <div className={`mt-1 text-lg font-bold ${data.netProfit >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600"}`}>
            {formatRub(data.netProfit)}
          </div>
        </div>
      </div>
    </div>
  );
}

export function OfflineReportsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, downloadCsv } = ctx;
  const today = todayLocalIso();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);

  const report = useMemo(() => {
    const issued = snapshot.contracts.filter((c) => c.startDate && c.startDate >= from && c.startDate <= to);
    const issuedSum = issued.reduce((s, c) => s + c.totalAmount, 0);
    const payments = (snapshot.recentPayments ?? []).filter((p) => p.date >= from && p.date <= to);
    const collectedSum = payments.reduce((s, p) => s + p.amount, 0);
    const expensesSum = (snapshot.cashboxTransactions ?? [])
      .filter((t) => t.date >= from && t.date <= to && t.type === "EXPENSE")
      .reduce((s, t) => s + Math.abs(t.amount), 0);

    const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
    const portfolio = active.reduce((s, c) => s + c.remainingAmount, 0);
    const overdue = active.filter((c) => c.isOverdue).reduce((s, c) => s + c.overdueAmount, 0);
    const parPct = portfolio > 0 ? ((overdue / portfolio) * 100).toFixed(1) : "0.0";

    const byManager = new Map<string, { name: string; count: number; total: number }>();
    for (const c of issued) {
      const key = c.managerName || "Без менеджера";
      const cur = byManager.get(key) ?? { name: key, count: 0, total: 0 };
      cur.count += 1;
      cur.total += c.totalAmount;
      byManager.set(key, cur);
    }

    return {
      issuedCount: issued.length,
      issuedSum,
      collectedCount: payments.length,
      collectedSum,
      expensesSum,
      portfolio,
      overdue,
      parPct,
      managers: [...byManager.values()].sort((a, b) => b.total - a.total),
    };
  }, [snapshot, from, to]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Отчёты</h1>
          <p className="text-xs text-slate-500">Аналитика за выбранный период по локальному снимку</p>
        </div>
        <button type="button" onClick={() => downloadCsv("full")} className="btn-sec px-3 py-1.5 text-xs">
          Скачать CSV
        </button>
      </div>

      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="block">
          <span className="label">С даты</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="label">По дату</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="input" />
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4">
          <div className="text-xs text-slate-500">Выдано договоров</div>
          <div className="mt-1 text-lg font-bold text-slate-900 dark:text-emerald-50">{formatRub(report.issuedSum)}</div>
          <div className="text-[11px] text-slate-400">Штук: {report.issuedCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Собрано за период</div>
          <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{formatRub(report.collectedSum)}</div>
          <div className="text-[11px] text-slate-400">Оплат: {report.collectedCount}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Расходы</div>
          <div className="mt-1 text-lg font-bold text-rose-600">{formatRub(report.expensesSum)}</div>
        </div>
        <div className="card p-4">
          <div className="text-xs text-slate-500">Доля просрочки (PAR)</div>
          <div className="mt-1 text-lg font-bold text-amber-600">{report.parPct}%</div>
          <div className="text-[11px] text-slate-400">{formatRub(report.overdue)} из {formatRub(report.portfolio)}</div>
        </div>
      </div>

      {report.managers.length > 0 && (
        <div className="card p-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">Выдачи по менеджерам</h2>
          <div className="divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
            {report.managers.map((m) => (
              <div key={m.name} className="flex items-center justify-between py-2 text-xs">
                <span className="font-medium text-slate-900 dark:text-emerald-50">{m.name}</span>
                <span>{m.count} дог. · <strong>{formatRub(m.total)}</strong></span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
