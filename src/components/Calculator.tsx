"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { calcContract, formatRub, formatBp, pickTariff, type MarkupPeriodT, type MarkupBaseT } from "@/lib/money";
import type { TariffOpt } from "./ContractForm";

const num = (s: string) => {
  const v = parseFloat(s.replace(/\s/g, "").replace(",", "."));
  return Number.isFinite(v) ? v : 0;
};

export function Calculator({ tariffs = [], allowCreate = false }: { tariffs?: TariffOpt[]; allowCreate?: boolean }) {
  const [price, setPrice] = useState("98000");
  const [down, setDown] = useState("20000");
  const [term, setTerm] = useState(6);
  const [useTariff, setUseTariff] = useState(tariffs.length > 0);
  const [rate, setRate] = useState("4");
  const [period, setPeriod] = useState<MarkupPeriodT>("MONTH");
  const [base, setBase] = useState<MarkupBaseT>("REMAINDER");
  const [roundTo, setRoundTo] = useState(100);
  const [mode, setMode] = useState<"LAST" | "EQUAL">("LAST");
  const [clientView, setClientView] = useState(false);
  const [interval, setInterval_] = useState(0);
  const priceK = Math.round(num(price) * 100), downK = Math.round(num(down) * 100);
  const tariff = useTariff ? pickTariff(tariffs, term, priceK, downK) : null;
  const res = useMemo(() => {
    try {
      return calcContract({
        price: priceK, downPayment: downK, termMonths: term,
        markupBp: tariff ? tariff.markupBp : Math.round(num(rate) * 100),
        period: tariff ? tariff.period : period, base: tariff ? tariff.base : base, roundTo, mode, intervalDays: interval || null,
      });
    } catch (e) { return (e as Error).message; }
  }, [priceK, downK, term, tariff, rate, period, base, roundTo, mode, interval]);
  const seg = (active: boolean) => "flex-1 rounded-lg px-2 py-1.5 text-xs font-medium transition active:scale-95 " + (active ? "bg-white text-slate-900 shadow-sm dark:bg-slate-700 dark:text-white" : "text-slate-500");
  return (
    <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-xs dark:bg-slate-800">
        {[[0, "раз в месяц"], [7, "каждую неделю"], [14, "раз в 2 недели"]].map(([v, l]) => <button key={v} type="button" className={seg(interval === v)} onClick={() => setInterval_(v as number)}>{l}</button>)}
      </div>
      <button type="button" onClick={() => setClientView(!clientView)} className={clientView ? "btn btn-sm" : "btn-sec btn-sm"}>{clientView ? "← Вернуть расчёт" : "Показать клиенту"}</button>
    </div>
    <div className={clientView ? "mx-auto max-w-xl" : "grid gap-4 lg:grid-cols-2"}>
      {!clientView && <div className="card space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <label className="block"><span className="label">Цена товара, ₽</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="input text-lg" /></label>
          <label className="block"><span className="label">Первый взнос, ₽</span><input inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} className="input text-lg" /></label>
        </div>
        <div>
          <span className="label">Срок: {term} мес.</span>
          <input type="range" min={1} max={36} value={term} onChange={(e) => setTerm(parseInt(e.target.value, 10))} className="w-full accent-brand-600" />
          <div className="mt-1 flex flex-wrap gap-1.5">
            {[3, 6, 9, 12, 18, 24].map((n) => <button key={n} type="button" onClick={() => setTerm(n)} className={"rounded-lg border px-2.5 py-1 text-xs transition active:scale-95 " + (term === n ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 dark:border-slate-700")}>{n}</button>)}
          </div>
        </div>
        {tariffs.length > 0 && (
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={useTariff} onChange={(e) => setUseTariff(e.target.checked)} className="accent-brand-600" /> По моим тарифам {useTariff && (tariff ? <span className="muted">— «{tariff.name}»</span> : <span className="text-amber-600">— нет подходящего</span>)}</label>
        )}
        {!tariff && (
          <>
            <label className="block"><span className="label">Наценка, %</span><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className="input" /></label>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"><button type="button" className={seg(period === "MONTH")} onClick={() => setPeriod("MONTH")}>в месяц</button><button type="button" className={seg(period === "TERM")} onClick={() => setPeriod("TERM")}>за весь срок</button></div>
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"><button type="button" className={seg(base === "REMAINDER")} onClick={() => setBase("REMAINDER")}>от остатка после взноса</button><button type="button" className={seg(base === "PRICE")} onClick={() => setBase("PRICE")}>от цены товара</button></div>
          </>
        )}
        <div>
          <span className="label">Округлить платёж</span>
          <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            {[[1, "Без"], [10000, "До 100 ₽"], [100000, "До 1 000 ₽"]].map(([v, l]) => <button key={v} type="button" className={seg(roundTo === v)} onClick={() => setRoundTo(v as number)}>{l}</button>)}
          </div>
        </div>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800"><button type="button" className={seg(mode === "LAST")} onClick={() => setMode("LAST")}>разница в последний</button><button type="button" className={seg(mode === "EQUAL")} onClick={() => setMode("EQUAL")}>ровные платежи</button></div>
      </div>}
      <div className="card">
        {typeof res === "string" ? <p className="text-sm text-rose-600">{res}</p> : (
          <div className="space-y-4">
            <div className="rounded-2xl bg-gradient-to-br from-brand-600 to-brand-800 p-5 text-white shadow-lg shadow-brand-900/20">
              <div className="text-sm opacity-80">{interval ? "Платёж каждые " + interval + " дн." : "Платёж в месяц"}</div>
              <div key={res.monthly} className="page-enter text-4xl font-semibold tracking-tight tabular-nums">{formatRub(res.monthly)}</div>
              <div className="mt-1 text-xs opacity-80">{res.lastPayment !== res.monthly ? "последний — " + formatRub(res.lastPayment) : term + " платежей поровну"}{clientView ? " · без процентов и штрафов" : ""}</div>
            </div>
            <dl className="grid grid-cols-2 gap-3 text-sm">
              {!clientView && <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><dt className="muted text-xs">Наценка</dt><dd className="font-semibold tabular-nums">{formatRub(res.markup)}</dd><dd className="muted text-xs">{formatBp(res.markupOfPriceBp)} от цены</dd></div>}
              {clientView && <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><dt className="muted text-xs">Цена товара</dt><dd className="font-semibold tabular-nums">{formatRub(priceK)}</dd></div>}
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><dt className="muted text-xs">Сумма договора</dt><dd className="font-semibold tabular-nums">{formatRub(res.total)}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><dt className="muted text-xs">Первый взнос</dt><dd className="font-semibold tabular-nums">{formatRub(downK)}</dd></div>
              <div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800/60"><dt className="muted text-xs">В рассрочку</dt><dd className="font-semibold tabular-nums">{formatRub(res.financed)}</dd></div>
            </dl>
            <ol className="max-h-60 space-y-1 overflow-y-auto text-sm">
              {res.amounts.map((a, i) => <li key={i} className="flex justify-between border-b border-slate-100 py-1 dark:border-slate-800"><span className="muted">{i + 1}-й платёж</span><span className="tabular-nums">{formatRub(a)}</span></li>)}
            </ol>
            <p className="muted text-xs">Наценка известна в день сделки и не растёт: ни процентов, ни штрафов.</p>
            {allowCreate && !clientView && <Link href={"/contracts/new?price=" + num(price) + "&down=" + num(down) + "&term=" + term + (interval ? "&interval=" + interval + (tariff || priceK <= downK ? "" : "&markup=" + Math.round((res.markup * 10000) / (priceK - downK)) / 100) : tariff ? "" : "&markup=" + num(rate) * (period === "MONTH" ? term : 1) * (base === "PRICE" && priceK > downK ? priceK / (priceK - downK) : 1))} className="btn w-full">Оформить договор с этим расчётом</Link>}
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
