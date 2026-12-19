"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  FilterButton, ListCard, ListEmpty, ListFooter, Pill, PillRow, PillSelect, SearchBox, matchQuery, rub,
} from "./ListKit";

export type JournalRow = {
  id: string;
  dateLabel: string;
  cashboxId: string;
  cashboxName: string;
  typeLabel: string;
  category: string;
  note: string;
  actor: string;
  amount: number;
  balance: number;
};

type Kind = "all" | "in" | "out";

export function JournalList({
  rows: all,
  cashboxes,
  from,
  to,
  initialCashbox = "all",
  initialKind = "all",
}: {
  rows: JournalRow[];
  cashboxes: { id: string; name: string }[];
  from: string;
  to: string;
  initialCashbox?: string;
  initialKind?: string;
}) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>(initialKind === "in" || initialKind === "out" ? initialKind : "all");
  const [cashbox, setCashbox] = useState<string>(initialCashbox);
  const [showDates, setShowDates] = useState(false);

  const byBox = useMemo(
    () => (cashbox === "all" ? all : all.filter((r) => r.cashboxId === cashbox)),
    [all, cashbox],
  );

  const counts = useMemo(
    () => ({
      all: byBox.length,
      in: byBox.filter((r) => r.amount > 0).length,
      out: byBox.filter((r) => r.amount < 0).length,
    }),
    [byBox],
  );

  const rows = useMemo(
    () =>
      byBox.filter((r) => {
        if (kind === "in" && r.amount <= 0) return false;
        if (kind === "out" && r.amount >= 0) return false;
        return matchQuery(q, [r.typeLabel, r.category, r.note, r.cashboxName, r.actor, r.dateLabel]);
      }),
    [byBox, kind, q],
  );

  const net = useMemo(() => rows.reduce((s, r) => s + r.amount, 0), [rows]);

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Операция, категория, комментарий" />
        <FilterButton active={showDates} onClick={() => setShowDates((v) => !v)} label="Выбрать период" />
      </div>

      {showDates && (
        <form className="card no-print grid grid-cols-2 gap-2 !p-3 sm:grid-cols-3">
          <input type="hidden" name="cashbox" value={cashbox} />
          <input type="hidden" name="kind" value={kind} />
          <input type="date" name="from" defaultValue={from} className="input" />
          <input type="date" name="to" defaultValue={to} className="input" />
          <button className="btn col-span-2 sm:col-span-1">Показать период</button>
        </form>
      )}

      <PillRow>
        <Pill active={kind === "all"} onClick={() => setKind("all")} count={counts.all}>Все</Pill>
        <Pill active={kind === "in"} onClick={() => setKind("in")} count={counts.in}>Приходы</Pill>
        <Pill active={kind === "out"} onClick={() => setKind("out")} count={counts.out}>Расходы</Pill>
        {cashboxes.length > 1 && (
          <>
            <span className="mx-0.5 h-6 w-px shrink-0 bg-[#0f2d1e]/10 dark:bg-emerald-400/15" />
            <PillSelect
              value={cashbox}
              onChange={setCashbox}
              options={[{ value: "all", label: "Все кассы" }, ...cashboxes.map((b) => ({ value: b.id, label: b.name }))]}
            />
          </>
        )}
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Операций за выбранный период нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((t) => {
              const plus = t.amount > 0;
              return (
                <div key={t.id} className="flex items-center gap-3 px-4 py-3">
                  <span
                    aria-hidden
                    className={
                      "flex size-9 shrink-0 items-center justify-center rounded-full text-base font-semibold " +
                      (plus
                        ? "bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300"
                        : "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300")
                    }
                  >
                    {plus ? "↓" : "↑"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">
                      {t.typeLabel}
                      {t.category ? " · " + t.category : ""}
                    </div>
                    <div className="muted truncate text-xs">
                      {t.dateLabel} ·{" "}
                      <Link href={"/cashboxes/" + t.cashboxId} className="hover:underline">
                        {t.cashboxName}
                      </Link>
                      {t.note ? " · " + t.note : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div
                      className={
                        "text-[15px] font-semibold " +
                        (plus ? "text-[#148f47] dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")
                      }
                    >
                      {plus ? "+" : ""}
                      {rub(t.amount)}
                    </div>
                    <div className="muted text-xs">
                      {cashbox === "all" ? "ост. " + rub(t.balance) : t.actor || "ост. " + rub(t.balance)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <ListFooter
          left={"Операций: " + rows.length}
          right={(net > 0 ? "+" : "") + rub(net)}
        />
      </ListCard>
    </div>
  );
}
