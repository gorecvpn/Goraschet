"use client";

import { useMemo, useState } from "react";
import {
  calcContract,
  formatBp,
  formatRub,
  generateSchedule,
  parsePercentBp,
  parseRub,
  pickTariff,
  type MarkupBaseT,
  type MarkupPeriodT,
} from "@/lib/money";
import { PageHeader } from "@/components/ui";
import { MonthsPicker } from "@/components/MonthsPicker";
import { formatIsoDateRu, todayLocalIso, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineCalculatorTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, openContractWithPrefill } = ctx;
  const tariffs = snapshot.tariffs ?? [];
  const defaultRound = snapshot.org?.roundTo ?? 100;

  const [priceStr, setPriceStr] = useState("98000");
  const [downStr, setDownStr] = useState("20000");
  const [term, setTerm] = useState(6);
  const [useTariff, setUseTariff] = useState(tariffs.length > 0);
  const [markupStr, setMarkupStr] = useState(
    String((snapshot.org?.defaultMarkupBp ?? 1500) / 100),
  );
  const [markupBase, setMarkupBase] = useState<MarkupBaseT>("REMAINDER");
  const [markupPeriod, setMarkupPeriod] = useState<MarkupPeriodT>("TERM");
  const [roundTo, setRoundTo] = useState(defaultRound);
  const [mode, setMode] = useState<"LAST" | "EQUAL">("LAST");
  const [clientView, setClientView] = useState(false);

  const priceK = parseRub(priceStr);
  const downK = parseRub(downStr);
  const tariff = useTariff ? pickTariff(tariffs.map((t) => ({ ...t, active: true })), term, priceK, downK) : null;

  const result = useMemo(() => {
    try {
      if (!priceK || priceK <= 0 || !term || term < 1 || downK >= priceK) {
        return "Укажите цену товара больше первого взноса и срок от 1 мес.";
      }
      const calc = calcContract({
        price: priceK,
        downPayment: Math.max(0, downK),
        termMonths: term,
        markupBp: tariff ? tariff.markupBp : Math.max(0, parsePercentBp(markupStr)),
        period: tariff ? tariff.period : markupPeriod,
        base: tariff ? tariff.base : markupBase,
        roundTo,
        mode,
      });
      const firstDue = new Date(todayLocalIso() + "T00:00:00Z");
      firstDue.setUTCMonth(firstDue.getUTCMonth() + 1);
      const schedule = generateSchedule(calc.financed, term, firstDue, roundTo);
      return { calc, schedule };
    } catch (e) {
      return (e as Error).message;
    }
  }, [priceK, downK, term, tariff, markupStr, markupPeriod, markupBase, roundTo, mode]);

  const seg = (active: boolean) =>
    "flex-1 rounded-full px-3 py-1.5 text-xs font-semibold leading-4 transition-all duration-200 active:scale-95 " +
    (active
      ? "bg-white text-[#0d2118] shadow-sm dark:bg-[#193026] dark:text-white"
      : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/65 dark:hover:text-white");

  const canCreate = snapshot.permissions?.canManageContracts ?? true;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Калькулятор рассрочки"
        subtitle="Расчёт по договору мурабахи без процентов и штрафов"
        actions={
          <button
            type="button"
            onClick={() => setClientView((v) => !v)}
            className={clientView ? "btn btn-sm rounded-full px-4" : "btn-sec btn-sm rounded-full px-4"}
          >
            {clientView ? "← Вернуть расчёт" : "Экран клиента"}
          </button>
        }
      />

      <div className={clientView ? "mx-auto max-w-xl" : "grid gap-5 lg:grid-cols-2"}>
        {!clientView && (
          <div className="card space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="label">Цена товара, ₽</span>
                <input
                  inputMode="decimal"
                  value={priceStr}
                  onChange={(e) => setPriceStr(e.target.value)}
                  className="input"
                />
              </label>
              <label className="block">
                <span className="label">Первый взнос, ₽</span>
                <input
                  inputMode="decimal"
                  value={downStr}
                  onChange={(e) => setDownStr(e.target.value)}
                  className="input"
                />
              </label>
            </div>

            <div>
              <span className="label">Срок рассрочки, мес.</span>
              <MonthsPicker value={term} onChange={setTerm} />
            </div>

            {tariffs.length > 0 && (
              <div className="flex rounded-full bg-[#e6f3ec] p-1 dark:bg-emerald-950/70">
                <button type="button" onClick={() => setUseTariff(true)} className={seg(useTariff)}>
                  По тарифу
                </button>
                <button type="button" onClick={() => setUseTariff(false)} className={seg(!useTariff)}>
                  Вручную
                </button>
              </div>
            )}

            {useTariff && tariff ? (
              <div className="rounded-2xl bg-[#ecfdf3] px-3.5 py-2.5 text-xs text-[#148f47] dark:bg-emerald-950/50 dark:text-emerald-300">
                Тариф <b>{tariff.name}</b> · наценка {formatBp(tariff.markupBp)}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="label">Наценка, %</span>
                  <input
                    inputMode="decimal"
                    value={markupStr}
                    onChange={(e) => setMarkupStr(e.target.value)}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">Период наценки</span>
                  <select
                    value={markupPeriod}
                    onChange={(e) => setMarkupPeriod(e.target.value as MarkupPeriodT)}
                    className="input"
                  >
                    <option value="TERM">За весь срок</option>
                    <option value="MONTH">В месяц</option>
                  </select>
                </label>
                <label className="block col-span-2">
                  <span className="label">База наценки</span>
                  <select
                    value={markupBase}
                    onChange={(e) => setMarkupBase(e.target.value as MarkupBaseT)}
                    className="input"
                  >
                    <option value="REMAINDER">На остаток (цена − взнос)</option>
                    <option value="PRICE">На полную цену</option>
                  </select>
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <div>
                <span className="label">Округление</span>
                <div className="flex rounded-full bg-[#e6f3ec] p-1 dark:bg-emerald-950/70">
                  {[1, 100, 500].map((r) => (
                    <button key={r} type="button" onClick={() => setRoundTo(r)} className={seg(roundTo === r)}>
                      {r === 1 ? "Нет" : r + " ₽"}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <span className="label">График</span>
                <div className="flex rounded-full bg-[#e6f3ec] p-1 dark:bg-emerald-950/70">
                  <button type="button" onClick={() => setMode("LAST")} className={seg(mode === "LAST")}>
                    Ровные
                  </button>
                  <button type="button" onClick={() => setMode("EQUAL")} className={seg(mode === "EQUAL")}>
                    Точно
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="space-y-4">
          {typeof result === "string" ? (
            <div className="card text-sm text-rose-600 dark:text-rose-400">{result}</div>
          ) : (
            <>
              <div className="sber-banner p-5 sm:p-6">
                <div className="text-xs font-medium text-emerald-200/85">Ежемесячный платёж</div>
                <div className="mt-1 text-3xl font-extrabold tracking-tight text-white sm:text-4xl">
                  {formatRub(result.calc.monthly)}
                </div>
                <div className="mt-1.5 text-xs text-emerald-100/80">
                  {term} мес. · без процентов и штрафов
                  {result.calc.lastPayment !== result.calc.monthly
                    ? ` · последний платёж ${formatRub(result.calc.lastPayment)}`
                    : ""}
                </div>
              </div>

              <div className="card space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl bg-[#f2fcf6] p-3.5 dark:bg-emerald-950/40">
                    <div className="muted text-xs">Итого</div>
                    <div className="mt-1 text-lg font-bold text-[#0d2118] dark:text-white">
                      {formatRub(result.calc.total)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#f2fcf6] p-3.5 dark:bg-emerald-950/40">
                    <div className="muted text-xs">Наценка</div>
                    <div className="mt-1 text-lg font-bold text-[#148f47] dark:text-emerald-300">
                      {formatRub(result.calc.markup)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#f2fcf6] p-3.5 dark:bg-emerald-950/40">
                    <div className="muted text-xs">Первый взнос</div>
                    <div className="mt-1 text-lg font-bold text-[#0d2118] dark:text-white">
                      {formatRub(downK)}
                    </div>
                  </div>
                  <div className="rounded-2xl bg-[#f2fcf6] p-3.5 dark:bg-emerald-950/40">
                    <div className="muted text-xs">К доплате</div>
                    <div className="mt-1 text-lg font-bold text-[#0d2118] dark:text-white">
                      {formatRub(result.calc.financed)}
                    </div>
                  </div>
                </div>

                {canCreate && (
                  <button
                    type="button"
                    onClick={() =>
                      openContractWithPrefill({
                        price: priceStr,
                        down: downStr,
                        months: String(term),
                        markup: tariff ? String(tariff.markupBp / 100) : markupStr,
                        markupBase: tariff ? tariff.base : markupBase,
                        markupPeriod: tariff ? tariff.period : markupPeriod,
                      })
                    }
                    className="btn w-full rounded-full py-2.5"
                  >
                    Оформить договор с этими параметрами →
                  </button>
                )}

                <div className="max-h-60 overflow-auto rounded-2xl border border-[#0f2d1e]/[0.07] dark:border-emerald-400/12">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#f4fbf7] text-[#567164] dark:bg-emerald-950/50 dark:text-emerald-200/70">
                      <tr>
                        <th className="px-3 py-2">#</th>
                        <th className="px-3 py-2">Дата платежа</th>
                        <th className="px-3 py-2 text-right">Сумма</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                      {result.schedule.map((row) => (
                        <tr key={row.index}>
                          <td className="px-3 py-2 text-[#6b8577]">{row.index}</td>
                          <td className="px-3 py-2">{formatIsoDateRu(row.dueDate.toISOString().slice(0, 10))}</td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums">{formatRub(row.amount)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
