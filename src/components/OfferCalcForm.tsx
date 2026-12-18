"use client";
import { useMemo, useState } from "react";
import { formatRub } from "@/lib/money";
import { SubmitButton } from "./SubmitButton";

export function OfferCalcForm({
  action,
  itemPriceKopecks,
  defaultTermMonths,
  defaultIntervalDays,
  existing,
}: {
  action: (fd: FormData) => Promise<void>;
  itemPriceKopecks: number;
  defaultTermMonths: number;
  defaultIntervalDays: number | null;
  existing?: {
    downPayment: number;
    markupBp: number;
    termMonths: number;
    intervalDays: number | null;
    fulfillmentMode: string;
    officeAddress: string | null;
    managerContact: string | null;
    comment: string | null;
  } | null;
}) {
  const [downRub, setDownRub] = useState(existing ? String(existing.downPayment / 100) : "0");
  const [markupPct, setMarkupPct] = useState(existing ? String(existing.markupBp / 100) : "20");
  const [term, setTerm] = useState(String(existing?.termMonths ?? defaultTermMonths));
  const [interval, setInterval] = useState(existing?.intervalDays ? String(existing.intervalDays) : defaultIntervalDays ? String(defaultIntervalDays) : "");
  const [mode, setMode] = useState(existing?.fulfillmentMode ?? "BOTH");

  const preview = useMemo(() => {
    const down = Math.max(0, Math.round((parseFloat(downRub.replace(",", ".")) || 0) * 100));
    const bp = Math.max(0, Math.round((parseFloat(markupPct.replace(",", ".")) || 0) * 100));
    const n = Math.max(1, Math.min(120, parseInt(term, 10) || 1));
    const base = Math.max(0, itemPriceKopecks - Math.min(down, itemPriceKopecks));
    const markup = Math.round((base * bp) / 10000 / 100) * 100;
    const total = itemPriceKopecks + markup;
    const financed = Math.max(0, total - Math.min(down, itemPriceKopecks));
    const payment = Math.round(financed / n / 100) * 100;
    return { down, markup, total, financed, payment, n };
  }, [downRub, markupPct, term, itemPriceKopecks]);

  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Наценка за весь срок, %</span>
          <input
            name="markupPercent"
            required
            inputMode="decimal"
            value={markupPct}
            onChange={(e) => setMarkupPct(e.target.value)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="label">Первый взнос, ₽</span>
          <input
            name="downPayment"
            inputMode="decimal"
            value={downRub}
            onChange={(e) => setDownRub(e.target.value)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="label">Срок (число платежей)</span>
          <input
            name="termMonths"
            type="number"
            min={1}
            max={60}
            required
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="input tabular-nums"
          />
        </label>
        <label className="block">
          <span className="label">Периодичность платежей</span>
          <select name="intervalDays" value={interval} onChange={(e) => setInterval(e.target.value)} className="input">
            <option value="">Ежемесячно</option>
            <option value="14">Раз в 2 недели</option>
            <option value="7">Раз в неделю</option>
          </select>
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Формат оформления и выкупа</span>
          <select name="fulfillmentMode" value={mode} onChange={(e) => setMode(e.target.value)} className="input">
            <option value="BOTH">В офисе или дистанционно (на выбор покупателя)</option>
            <option value="OFFICE">Только в офисе / при встрече с менеджером</option>
            <option value="REMOTE">Только дистанционно (подписание PIN-кодом)</option>
          </select>
        </label>
        <label className="block">
          <span className="label">Адрес офиса / точки встречи</span>
          <input
            name="officeAddress"
            defaultValue={existing?.officeAddress ?? ""}
            placeholder="г. Махачкала, ул. ..."
            className="input"
          />
        </label>
        <label className="block">
          <span className="label">Контакт менеджера</span>
          <input
            name="managerContact"
            defaultValue={existing?.managerContact ?? ""}
            placeholder="+7 999 000-00-00"
            className="input"
          />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Комментарий к предложению</span>
          <textarea
            name="comment"
            rows={2}
            defaultValue={existing?.comment ?? ""}
            placeholder="Условия встречи, время работы, дополнительные требования..."
            className="input"
          />
        </label>
      </div>

      <div className="rounded-2xl bg-[#0e3627] p-4 text-white">
        <div className="text-xs font-semibold text-emerald-300">Предпросмотр условий мурабахи (0% штрафов)</div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div>
            <div className="text-[11px] text-emerald-100/70">Цена товара</div>
            <div className="text-sm font-bold tabular-nums">{formatRub(itemPriceKopecks)}</div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/70">Наценка</div>
            <div className="text-sm font-bold tabular-nums">{formatRub(preview.markup)}</div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/70">Итого договор</div>
            <div className="text-sm font-extrabold text-emerald-300 tabular-nums">{formatRub(preview.total)}</div>
          </div>
          <div>
            <div className="text-[11px] text-emerald-100/70">Платёж ({preview.n}×)</div>
            <div className="text-sm font-extrabold tabular-nums">{formatRub(preview.payment)}</div>
          </div>
        </div>
      </div>

      <SubmitButton className="btn w-full py-3 text-sm">
        {existing ? "Обновить предложение" : "Одобрить заявку и отправить предложение"}
      </SubmitButton>
    </form>
  );
}
