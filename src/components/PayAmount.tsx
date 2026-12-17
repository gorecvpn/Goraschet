"use client";
import { useState } from "react";
import { formatRub, parseRub } from "@/lib/money";

/** Поле суммы с быстрыми кнопками и подсказкой «сколько останется». */
export function PayAmount({ nearest, overdue, remaining }: { nearest: number; overdue: number; remaining: number }) {
  const [v, setV] = useState(nearest ? String(nearest / 100) : "");
  let k = 0;
  try { k = parseRub(v); } catch { k = 0; }
  const after = remaining - k;
  const chip = "rounded-lg border border-slate-200 px-2 py-0.5 text-xs transition hover:bg-slate-50 active:scale-95 dark:border-slate-700 dark:hover:bg-slate-800";
  return (
    <div className="space-y-1.5">
      <label className="block"><span className="label">Сумма, ₽</span><input name="amount" inputMode="decimal" required value={v} onChange={(e) => setV(e.target.value)} className="input text-lg font-semibold" /></label>
      <div className="flex flex-wrap gap-1">
        {nearest > 0 && <button type="button" className={chip} onClick={() => setV(String(nearest / 100))}>Ближайший {formatRub(nearest)}</button>}
        {overdue > 0 && overdue !== nearest && <button type="button" className={chip} onClick={() => setV(String(overdue / 100))}>Просрочка {formatRub(overdue)}</button>}
        <button type="button" className={chip} onClick={() => setV(String(remaining / 100))}>Весь остаток {formatRub(remaining)}</button>
      </div>
      {k > 0 && <p className={"text-xs " + (after < 0 ? "text-rose-600" : "muted")}>{after < 0 ? "Больше остатка — для закрытия используйте досрочное погашение" : after === 0 ? "Договор будет закрыт" : "Останется " + formatRub(after)}</p>}
    </div>
  );
}
