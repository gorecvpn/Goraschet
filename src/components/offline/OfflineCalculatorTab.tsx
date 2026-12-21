"use client";

import { useMemo, useState } from "react";
import {
  calcContract,
  formatRub,
  generateSchedule,
  parsePercentBp,
  parseRub,
  type MarkupBaseT,
  type MarkupPeriodT,
} from "@/lib/money";
import { addOneMonthIso } from "@/lib/offlineSyncPure";
import { formatIsoDateRu, todayLocalIso, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineCalculatorTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, openContractWithPrefill } = ctx;
  const roundTo = snapshot.org?.roundTo ?? 100;
  const defaultMarkup = String((snapshot.org?.defaultMarkupBp ?? 1500) / 100);

  const [priceStr, setPriceStr] = useState("50000");
  const [downStr, setDownStr] = useState("10000");
  const [monthsStr, setMonthsStr] = useState("6");
  const [markupStr, setMarkupStr] = useState(defaultMarkup);
  const [base, setBase] = useState<MarkupBaseT>("REMAINDER");
  const [period, setPeriod] = useState<MarkupPeriodT>("TERM");

  const result = useMemo(() => {
    const price = parseRub(priceStr);
    const down = parseRub(downStr);
    const months = Math.max(1, Math.min(120, Number(monthsStr) || 1));
    const bp = Math.max(0, parsePercentBp(markupStr));
    if (!price || price <= 0 || down >= price) return null;
    const calc = calcContract({
      price,
      downPayment: Math.max(0, down),
      termMonths: months,
      markupBp: bp,
      period,
      base,
      roundTo,
    });
    const firstIso = addOneMonthIso(todayLocalIso());
    const [y, m, d] = firstIso.split("-").map(Number);
    const schedule = generateSchedule(calc.financed, months, new Date(Date.UTC(y, (m || 1) - 1, d || 1)), roundTo);
    return { calc, schedule };
  }, [priceStr, downStr, monthsStr, markupStr, base, period, roundTo]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Калькулятор рассрочки</h1>
        <p className="text-xs text-slate-500">Расчёт мурабахи и мгновенный переход к оформлению договора</p>
      </div>

      <div className="card space-y-4 p-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Цена товара, ₽</span>
            <input inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Первый взнос, ₽</span>
            <input inputMode="decimal" value={downStr} onChange={(e) => setDownStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Срок, мес.</span>
            <input type="number" min={1} max={120} value={monthsStr} onChange={(e) => setMonthsStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Наценка, %</span>
            <input inputMode="decimal" value={markupStr} onChange={(e) => setMarkupStr(e.target.value)} className="input" />
          </label>
        </div>

        {/* Online Calculator Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full bg-emerald-50 p-1 dark:bg-emerald-950/60">
            <button
              type="button"
              onClick={() => setBase("REMAINDER")}
              className={
                base === "REMAINDER"
                  ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white shadow-sm"
                  : "rounded-full px-3 py-1 text-xs text-slate-600 dark:text-emerald-200"
              }
            >
              от остатка
            </button>
            <button
              type="button"
              onClick={() => setBase("PRICE")}
              className={
                base === "PRICE"
                  ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white shadow-sm"
                  : "rounded-full px-3 py-1 text-xs text-slate-600 dark:text-emerald-200"
              }
            >
              от цены
            </button>
          </div>

          <div className="inline-flex rounded-full bg-emerald-50 p-1 dark:bg-emerald-950/60">
            <button
              type="button"
              onClick={() => setPeriod("TERM")}
              className={
                period === "TERM"
                  ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white shadow-sm"
                  : "rounded-full px-3 py-1 text-xs text-slate-600 dark:text-emerald-200"
              }
            >
              за весь срок
            </button>
            <button
              type="button"
              onClick={() => setPeriod("MONTH")}
              className={
                period === "MONTH"
                  ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white shadow-sm"
                  : "rounded-full px-3 py-1 text-xs text-slate-600 dark:text-emerald-200"
              }
            >
              в месяц
            </button>
          </div>
        </div>

        {result && (
          <>
            {/* Dark-green monthly payment card */}
            <div className="rounded-2xl bg-gradient-to-br from-emerald-700 to-emerald-900 p-4 text-white shadow-sm">
              <div className="text-xs text-emerald-100/80">Ежемесячный платёж</div>
              <div className="mt-1 text-2xl font-bold">{formatRub(result.calc.monthly)}</div>
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() =>
                    openContractWithPrefill({
                      price: priceStr,
                      down: downStr,
                      months: monthsStr,
                      markup: markupStr,
                      markupBase: base,
                      markupPeriod: period,
                    })
                  }
                  className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-emerald-900 transition hover:bg-emerald-50"
                >
                  Оформить договор с этими условиями →
                </button>
              </div>
            </div>

            {/* 4 Mint Summary Cards */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl bg-emerald-50/80 p-3 dark:bg-emerald-950/40">
                <div className="text-[11px] text-slate-500">Сумма рассрочки</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-emerald-50">
                  {formatRub(result.calc.financed)}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50/80 p-3 dark:bg-emerald-950/40">
                <div className="text-[11px] text-slate-500">Наценка</div>
                <div className="mt-0.5 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                  {formatRub(result.calc.markup)}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50/80 p-3 dark:bg-emerald-950/40">
                <div className="text-[11px] text-slate-500">Первый взнос</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-emerald-50">
                  {formatRub(parseRub(downStr))}
                </div>
              </div>
              <div className="rounded-2xl bg-emerald-50/80 p-3 dark:bg-emerald-950/40">
                <div className="text-[11px] text-slate-500">Итого по договору</div>
                <div className="mt-0.5 text-sm font-bold text-slate-900 dark:text-emerald-50">
                  {formatRub(result.calc.total)}
                </div>
              </div>
            </div>

            {/* Schedule Table */}
            <div className="max-h-64 overflow-auto rounded-xl border border-emerald-100 dark:border-emerald-900/50">
              <table className="w-full text-left text-xs">
                <thead className="bg-emerald-50/80 text-slate-500 dark:bg-emerald-950/50">
                  <tr>
                    <th className="px-3 py-2">#</th>
                    <th className="px-3 py-2">Дата платежа</th>
                    <th className="px-3 py-2">Сумма</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100/60 dark:divide-emerald-900/40">
                  {result.schedule.map((row) => {
                    const iso = row.dueDate.toISOString().slice(0, 10);
                    return (
                      <tr key={row.index}>
                        <td className="px-3 py-1.5 text-slate-400">{row.index}</td>
                        <td className="px-3 py-1.5">{formatIsoDateRu(iso)}</td>
                        <td className="px-3 py-1.5 font-medium">{formatRub(row.amount)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
