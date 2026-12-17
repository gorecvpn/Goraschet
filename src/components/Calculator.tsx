"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { calcContract, formatRub, formatBp, pickTariff, type MarkupPeriodT, type MarkupBaseT } from "@/lib/money";
import { AnimatedRub } from "./Motion";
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

  const seg = (active: boolean) =>
    "flex-1 rounded-full px-3 py-1.5 text-xs font-semibold transition-all duration-200 active:scale-95 " +
    (active
      ? "bg-white text-[#0d2118] shadow-sm dark:bg-[#193026] dark:text-white"
      : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/65 dark:hover:text-white");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 rounded-full bg-[#e4f3eb] p-1 text-xs dark:bg-[#13221c]">
          {[[0, "раз в месяц"], [7, "каждую неделю"], [14, "раз в 2 недели"]].map(([v, l]) => (
            <button key={v} type="button" className={seg(interval === v)} onClick={() => setInterval_(v as number)}>{l}</button>
          ))}
        </div>
        <button type="button" onClick={() => setClientView(!clientView)} className={clientView ? "btn btn-sm rounded-full px-4" : "btn-sec btn-sm rounded-full px-4"}>
          {clientView ? "← Вернуть расчёт" : "Экран клиента"}
        </button>
      </div>

      <div className={clientView ? "mx-auto max-w-xl" : "grid gap-5 lg:grid-cols-2"}>
        {!clientView && (
          <div className="card space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <label className="block"><span className="label">Цена товара, ₽</span><input inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} className="input text-lg font-bold tabular-nums" /></label>
              <label className="block"><span className="label">Первый взнос, ₽</span><input inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} className="input text-lg font-bold tabular-nums" /></label>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <span className="label mb-0">Срок</span>
                <span className="rounded-full bg-[#e9fbf1] px-2.5 py-0.5 text-xs font-bold text-[#138a40] dark:bg-emerald-900/50 dark:text-emerald-300">
                  {term} {interval ? "плат." : "мес."}
                </span>
              </div>
              <input type="range" min={1} max={36} value={term} onChange={(e) => setTerm(parseInt(e.target.value, 10))} className="w-full accent-[#19b965]" />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {[3, 6, 9, 12, 18, 24].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setTerm(n)}
                    className={"sber-chip " + (term === n ? "sber-chip-active" : "")}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {tariffs.length > 0 && (
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={useTariff} onChange={(e) => setUseTariff(e.target.checked)} className="accent-[#19b965]" />
                По моим тарифам {useTariff && (tariff ? <span className="muted">— «{tariff.name}»</span> : <span className="text-amber-600">— нет подходящего</span>)}
              </label>
            )}

            {!tariff && (
              <>
                <label className="block"><span className="label">Наценка, %</span><input inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} className="input font-semibold tabular-nums" /></label>
                <div className="flex gap-1 rounded-full bg-[#e4f3eb] p-1 dark:bg-[#13221c]">
                  <button type="button" className={seg(period === "MONTH")} onClick={() => setPeriod("MONTH")}>в месяц</button>
                  <button type="button" className={seg(period === "TERM")} onClick={() => setPeriod("TERM")}>за весь срок</button>
                </div>
                <div className="flex gap-1 rounded-full bg-[#e4f3eb] p-1 dark:bg-[#13221c]">
                  <button type="button" className={seg(base === "REMAINDER")} onClick={() => setBase("REMAINDER")}>от остатка после взноса</button>
                  <button type="button" className={seg(base === "PRICE")} onClick={() => setBase("PRICE")}>от цены товара</button>
                </div>
              </>
            )}

            <div>
              <span className="label">Округлить платёж</span>
              <div className="flex gap-1 rounded-full bg-[#e4f3eb] p-1 dark:bg-[#13221c]">
                {[[1, "Без"], [10000, "До 100 ₽"], [100000, "До 1 000 ₽"]].map(([v, l]) => (
                  <button key={v} type="button" className={seg(roundTo === v)} onClick={() => setRoundTo(v as number)}>{l}</button>
                ))}
              </div>
            </div>

            <div className="flex gap-1 rounded-full bg-[#e4f3eb] p-1 dark:bg-[#13221c]">
              <button type="button" className={seg(mode === "LAST")} onClick={() => setMode("LAST")}>разница в последний</button>
              <button type="button" className={seg(mode === "EQUAL")} onClick={() => setMode("EQUAL")}>ровные платежи</button>
            </div>
          </div>
        )}

        <div className="card">
          {typeof res === "string" ? <p className="text-sm text-rose-600">{res}</p> : (
            <div className="space-y-4">
              <div className="sber-banner rounded-[24px] p-6">
                <div className="relative z-10 text-xs font-semibold uppercase tracking-wider text-emerald-200/80">
                  {interval ? "Платёж каждые " + interval + " дн." : "Платёж в месяц"}
                </div>
                <div className="relative z-10 mt-1 text-4xl font-extrabold tracking-tight">
                  <AnimatedRub value={res.monthly} />
                </div>
                <div className="relative z-10 mt-2 text-xs text-emerald-100/80">
                  {res.lastPayment !== res.monthly ? "последний — " + formatRub(res.lastPayment) : term + " платежей поровну"}
                  {clientView ? " · без процентов и штрафов" : ""}
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-sm">
                {!clientView && (
                  <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                    <dt className="muted text-xs">Наценка</dt>
                    <dd className="mt-0.5 text-base font-bold tabular-nums">{formatRub(res.markup)}</dd>
                    <dd className="muted text-xs">{formatBp(res.markupOfPriceBp)} от цены</dd>
                  </div>
                )}
                {clientView && (
                  <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                    <dt className="muted text-xs">Цена товара</dt>
                    <dd className="mt-0.5 text-base font-bold tabular-nums">{formatRub(priceK)}</dd>
                  </div>
                )}
                <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                  <dt className="muted text-xs">Сумма договора</dt>
                  <dd className="mt-0.5 text-base font-bold tabular-nums">{formatRub(res.total)}</dd>
                </div>
                <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                  <dt className="muted text-xs">Первый взнос</dt>
                  <dd className="mt-0.5 text-base font-bold tabular-nums">{formatRub(downK)}</dd>
                </div>
                <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                  <dt className="muted text-xs">В рассрочку</dt>
                  <dd className="mt-0.5 text-base font-bold tabular-nums">{formatRub(res.financed)}</dd>
                </div>
              </dl>

              <ol className="max-h-60 space-y-1 overflow-y-auto pr-1 text-sm">
                {res.amounts.map((a, i) => (
                  <li key={i} className="flex justify-between border-b border-[#0f2d1e]/[0.06] py-1.5 dark:border-emerald-400/10">
                    <span className="muted">{i + 1}-й платёж</span>
                    <span className="font-semibold tabular-nums">{formatRub(a)}</span>
                  </li>
                ))}
              </ol>

              <p className="muted text-xs">Наценка известна в день сделки и не растёт: ни процентов, ни штрафов.</p>

              {allowCreate && !clientView && (
                <Link
                  href={
                    "/contracts/new?price=" + num(price) + "&down=" + num(down) + "&term=" + term +
                    (interval
                      ? "&interval=" + interval + (tariff || priceK <= downK ? "" : "&markup=" + Math.round((res.markup * 10000) / (priceK - downK)) / 100)
                      : tariff
                        ? ""
                        : "&markup=" + num(rate) * (period === "MONTH" ? term : 1) * (base === "PRICE" && priceK > downK ? priceK / (priceK - downK) : 1))
                  }
                  className="btn w-full py-3"
                >
                  Оформить договор с этим расчётом
                </Link>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
