"use client";
import { useMemo, useState } from "react";
import { calcContract, pickTariff, formatRub } from "@/lib/money";
import type { TariffOpt } from "./ContractForm";
import { SubmitButton } from "./SubmitButton";

type P = { id: string; name: string; description: string | null; price: number };

export function StorefrontForm({ action, products, tariffs, roundTo, color }: { action: (fd: FormData) => Promise<void>; products: P[]; tariffs: TariffOpt[]; roundTo: number; color: string }) {
  const [sel, setSel] = useState(products[0]?.id ?? "");
  const [custom, setCustom] = useState("");
  const [down, setDown] = useState("0");
  const [term, setTerm] = useState(6);
  const product = products.find((p) => p.id === sel);
  const price = product ? product.price : Math.round((parseFloat(custom.replace(",", ".")) || 0) * 100);
  const downK = Math.round((parseFloat(down.replace(",", ".")) || 0) * 100);
  const tariff = pickTariff(tariffs, term, price, downK) ?? tariffs.find((t) => t.isDefault) ?? null;
  const calc = useMemo(() => {
    try { return tariff ? calcContract({ price, downPayment: downK, termMonths: term, markupBp: tariff.markupBp, period: tariff.period, base: tariff.base, roundTo }) : null; } catch { return null; }
  }, [price, downK, term, tariff, roundTo]);
  const terms = [...new Set(tariffs.flatMap((t) => [t.minMonths, t.maxMonths]).concat([3, 6, 12]))].filter((n) => tariffs.some((t) => t.minMonths <= n && n <= t.maxMonths)).sort((a, b) => a - b);
  return (
    <form action={action} className="space-y-4">
      <input type="text" name="website" className="hidden" tabIndex={-1} autoComplete="off" />
      <input type="hidden" name="productId" value={sel} />
      {products.length > 0 && (
        <div className="grid gap-2 sm:grid-cols-2">
          {products.map((p) => (
            <button type="button" key={p.id} onClick={() => setSel(p.id)} className={"rounded-2xl border p-3 text-left transition active:scale-[0.98] " + (sel === p.id ? "border-transparent text-white shadow-lg" : "border-slate-200 bg-white hover:-translate-y-0.5 hover:shadow-md dark:border-slate-700 dark:bg-slate-900")} style={sel === p.id ? { background: color } : undefined}>
              <div className="font-medium">{p.name}</div>
              <div className="text-sm opacity-80">{formatRub(p.price)}</div>
              {p.description && <div className="mt-1 line-clamp-2 text-xs opacity-70">{p.description}</div>}
            </button>
          ))}
          <button type="button" onClick={() => setSel("")} className={"rounded-2xl border border-dashed p-3 text-left text-sm transition " + (sel === "" ? "border-slate-500" : "border-slate-300 dark:border-slate-700")}>Другой товар</button>
        </div>
      )}
      {!product && (
        <div className="grid gap-2 sm:grid-cols-2">
          <input name="productName" required placeholder="Какой товар нужен" className="input" />
          <input name="price" required inputMode="decimal" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="Цена, ₽" className="input" />
        </div>
      )}
      <div className="grid grid-cols-2 gap-2">
        <label className="block"><span className="label">Первый взнос, ₽</span><input name="down" inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} className="input" /></label>
        <label className="block"><span className="label">Срок, мес.</span><select name="term" value={term} onChange={(e) => setTerm(parseInt(e.target.value, 10))} className="input">{(terms.length ? terms : [3, 6, 12]).map((n) => <option key={n} value={n}>{n}</option>)}</select></label>
      </div>
      {calc && (
        <div key={calc.monthly} className="page-enter rounded-2xl p-4 text-white shadow-lg" style={{ background: color }}>
          <div className="text-sm opacity-80">Платёж в месяц</div>
          <div className="text-3xl font-semibold tabular-nums">{formatRub(calc.monthly)}</div>
          <div className="text-xs opacity-80">сумма договора {formatRub(calc.total)} · без процентов и штрафов</div>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-2">
        <input name="fullName" required placeholder="Ваше ФИО" className="input" />
        <input name="phone" required type="tel" placeholder="Телефон" className="input" />
        <input name="income" inputMode="decimal" placeholder="Доход в месяц, ₽ (необязательно)" className="input sm:col-span-2" />
        <textarea name="note" placeholder="Комментарий" className="input sm:col-span-2" />
      </div>
      <label className="flex items-start gap-2 text-xs"><input type="checkbox" name="consent" required className="mt-0.5" /> Согласен(на) на обработку персональных данных для рассмотрения заявки</label>
      <SubmitButton className="btn w-full py-3 text-base">Отправить заявку</SubmitButton>
    </form>
  );
}
