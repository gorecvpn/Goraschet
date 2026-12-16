"use client";
import { useMemo, useState } from "react";
import { formatRub } from "@/lib/money";

type C = { id: string; label: string; due: number; search: string };

export function PaymentPicker({ contracts, initial }: { contracts: C[]; initial?: string }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(initial ?? "");
  const [amount, setAmount] = useState(() => {
    const c = contracts.find((x) => x.id === initial);
    return c?.due ? String(c.due / 100) : "";
  });
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (s ? contracts.filter((c) => c.search.includes(s)) : contracts).slice(0, 50);
  }, [q, contracts]);
  return (
    <div className="space-y-3">
      <input type="hidden" name="contractId" value={sel} />
      <label className="block"><span className="label">Найти договор: клиент, телефон, №</span><input value={q} onChange={(e) => setQ(e.target.value)} className="input" placeholder="Начните вводить…" autoFocus={!initial} /></label>
      <div className="max-h-64 space-y-1 overflow-y-auto">
        {list.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => { setSel(c.id); if (c.due) setAmount(String(c.due / 100)); }}
            className={"flex w-full items-center justify-between rounded-xl border px-3 py-2 text-left text-sm transition active:scale-[0.99] " + (sel === c.id ? "border-brand-500 bg-brand-50 dark:bg-brand-900/30" : "border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800")}
          >
            <span>{c.label}</span>
            {c.due > 0 && <span className="muted text-xs">к оплате {formatRub(c.due)}</span>}
          </button>
        ))}
        {list.length === 0 && <div className="muted py-4 text-center text-sm">Не найдено</div>}
      </div>
      <label className="block"><span className="label">Сумма, ₽</span><input name="amount" inputMode="decimal" required value={amount} onChange={(e) => setAmount(e.target.value)} className="input text-lg font-semibold" /></label>
    </div>
  );
}
