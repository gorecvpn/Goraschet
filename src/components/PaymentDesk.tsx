"use client";
import { useEffect, useMemo, useState } from "react";
import { formatRub, parseRub } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export type DeskContract = {
  id: string; label: string; client: string; phone: string; search: string;
  overdue: number; overdueDays: number; dueToday: boolean; nearest: number; remaining: number;
  upcoming: { date: string; left: number }[];
};

/**
 * Касса: очередь «кто должен заплатить» сверху, выбор клавишами 1–9, суммы в одно касание
 * («ближайший платёж» / «весь остаток») и сразу видно, сколько останется после оплаты.
 */
export function PaymentDesk({ contracts, initial }: { contracts: DeskContract[]; initial?: string }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(initial ?? "");
  const cur = contracts.find((c) => c.id === sel) ?? null;
  const [amount, setAmount] = useState(() => (cur?.nearest ? String(cur.nearest / 100) : ""));
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? contracts.filter((c) => c.search.includes(s)) : contracts).slice(0, 60);
  }, [q, contracts]);
  const pick = (c: DeskContract) => { setSel(c.id); setAmount(c.nearest ? String(c.nearest / 100) : ""); };
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      const n = parseInt(e.key, 10);
      if (n >= 1 && n <= 9 && list[n - 1]) { e.preventDefault(); pick(list[n - 1]); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [list]);
  let amountK = 0;
  try { amountK = parseRub(amount); } catch { amountK = 0; }
  const after = cur ? cur.remaining - amountK : 0;
  const chip = "rounded-lg border px-2.5 py-1 text-xs transition active:scale-95 border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800";
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <input type="hidden" name="contractId" value={sel} />
      <div className="space-y-2">
        <input value={q} onChange={(e) => setQ(e.target.value)} className="input" placeholder="Клиент, телефон или № договора" autoFocus={!initial} />
        <p className="muted text-xs">Сверху — у кого просрочка и кто платит сегодня. Клавиши 1–9 выбирают строку.</p>
        <div className="max-h-[28rem] space-y-1 overflow-y-auto">
          {list.map((c, i) => (
            <button key={c.id} type="button" onClick={() => pick(c)}
              className={"flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition active:scale-[0.99] " + (sel === c.id ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800")}>
              <span className="w-4 text-xs text-slate-400">{i < 9 ? i + 1 : ""}</span>
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{c.client}</span><span className="muted block truncate text-xs">{c.label}</span></span>
              <span className="text-right text-xs">
                {c.overdue > 0 ? <span className="block font-semibold text-rose-600">{formatRub(c.overdue)} · {c.overdueDays} дн.</span> : c.dueToday ? <span className="block font-semibold text-amber-600">сегодня {formatRub(c.nearest)}</span> : c.nearest ? <span className="muted block">{formatRub(c.nearest)}</span> : null}
              </span>
            </button>
          ))}
          {list.length === 0 && <div className="muted py-4 text-center text-sm">Не найдено</div>}
        </div>
      </div>
      <div className="space-y-3">
        {cur ? (
          <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <div className="font-medium">{cur.client} <a href={"tel:+" + cur.phone} className="muted text-xs">+{cur.phone}</a></div>
            <div className="muted text-xs">{cur.label}</div>
            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
              <div><span className="muted">Остаток</span><div className="font-semibold">{formatRub(cur.remaining)}</div></div>
              <div><span className="muted">Просрочено</span><div className={"font-semibold " + (cur.overdue ? "text-rose-600" : "")}>{formatRub(cur.overdue)}</div></div>
            </div>
            {cur.upcoming.length > 0 && <ul className="mt-2 space-y-0.5 text-xs">{cur.upcoming.map((u, i) => <li key={i} className="flex justify-between"><span className="muted">{formatDate(u.date)}</span><span>{formatRub(u.left)}</span></li>)}</ul>}
          </div>
        ) : <div className="muted rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm dark:border-slate-700">Выберите договор слева</div>}
        <label className="block"><span className="label">Сумма, ₽</span><input name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className="input text-lg font-semibold" /></label>
        {cur && (
          <div className="flex flex-wrap gap-1.5">
            {cur.nearest > 0 && <button type="button" className={chip} onClick={() => setAmount(String(cur.nearest / 100))}>Ближайший · {formatRub(cur.nearest)}</button>}
            {cur.overdue > 0 && cur.overdue !== cur.nearest && <button type="button" className={chip} onClick={() => setAmount(String(cur.overdue / 100))}>Только просрочка · {formatRub(cur.overdue)}</button>}
            <button type="button" className={chip} onClick={() => setAmount(String(cur.remaining / 100))}>Весь остаток · {formatRub(cur.remaining)}</button>
          </div>
        )}
        {cur && amountK > 0 && <p className={"text-sm " + (after < 0 ? "text-rose-600" : "muted")}>{after < 0 ? "Больше остатка по договору" : after === 0 ? "После оплаты договор будет закрыт" : "Останется: " + formatRub(after)}</p>}
      </div>
    </div>
  );
}
