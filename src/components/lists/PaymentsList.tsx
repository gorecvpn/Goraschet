"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import {
  ActionSheet, Avatar, FilterButton, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, matchQuery, rub, type SheetItem,
} from "./ListKit";

export type PaymentRow = {
  id: string;
  date: string; // dd.mm.yyyy
  dateIso: string;
  createdAt: string;
  clientId: string;
  clientName: string;
  contractId: string;
  contractNumber: string;
  amount: number;
  kind: string;
  kindLabel: string;
  cashbox: string;
  user: string;
};

type Kind = "ALL" | "REGULAR" | "DOWN_PAYMENT" | "EARLY_PAYOFF";
type Sort = "new" | "old" | "sum" | "name";

export function PaymentsList({
  rows: all, initialKind = "ALL", filters, viewSwitch, periodNote,
}: {
  rows: PaymentRow[];
  initialKind?: string;
  /** Форма периода и кассы (серверная), раскрывается кнопкой фильтра */
  filters: ReactNode;
  viewSwitch?: ReactNode;
  periodNote?: string;
}) {
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<Kind>((["ALL", "REGULAR", "DOWN_PAYMENT", "EARLY_PAYOFF"] as string[]).includes(initialKind) ? (initialKind as Kind) : "ALL");
  const [sort, setSort] = useState<Sort>("new");
  const [showFilters, setShowFilters] = useState(false);
  const [menuId, setMenuId] = useState<string | null>(null);

  const searched = useMemo(() => all.filter((r) => matchQuery(q, [r.clientName, r.contractNumber, r.cashbox])), [all, q]);
  const counts = {
    ALL: searched.length,
    REGULAR: searched.filter((r) => r.kind === "REGULAR").length,
    DOWN_PAYMENT: searched.filter((r) => r.kind === "DOWN_PAYMENT").length,
    EARLY_PAYOFF: searched.filter((r) => r.kind === "EARLY_PAYOFF").length,
  };
  const rows = useMemo(() => {
    const f = kind === "ALL" ? searched : searched.filter((r) => r.kind === kind);
    return [...f].sort((a, b) => {
      if (sort === "old") return (a.dateIso + a.createdAt).localeCompare(b.dateIso + b.createdAt);
      if (sort === "sum") return b.amount - a.amount;
      if (sort === "name") return a.clientName.localeCompare(b.clientName, "ru");
      return (b.dateIso + b.createdAt).localeCompare(a.dateIso + a.createdAt);
    });
  }, [searched, kind, sort]);
  const total = rows.reduce((s, r) => s + r.amount, 0);
  const menu = all.find((r) => r.id === menuId) ?? null;
  const items: SheetItem[] = menu
    ? [
        { label: "Квитанция", href: "/payments/" + menu.id + "/receipt", icon: "🧾" },
        { label: "Открыть договор " + menu.contractNumber, href: "/contracts/" + menu.contractId, icon: "📄" },
        { label: "Карточка клиента", href: "/clients/" + menu.clientId, icon: "👤" },
      ]
    : [];

  const tabs: [Kind, string][] = [
    ["ALL", "Все"],
    ["REGULAR", "Очередные"],
    ["DOWN_PAYMENT", "Первый взнос"],
    ["EARLY_PAYOFF", "Досрочные"],
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Клиент, № договора, касса" />
        <FilterButton active={showFilters} onClick={() => setShowFilters((v) => !v)} label="Период и касса" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "new", label: "Сначала новые" },
            { value: "old", label: "Сначала старые" },
            { value: "sum", label: "По сумме" },
            { value: "name", label: "По клиенту" },
          ]}
        />
      </div>
      {showFilters && <div className="card !p-3">{filters}</div>}
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <PillRow>
            {tabs.map(([k, l]) => (
              <Pill key={k} active={kind === k} onClick={() => setKind(k)} count={counts[k]}>
                {l}
              </Pill>
            ))}
          </PillRow>
        </div>
        {viewSwitch}
      </div>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Оплат за период нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center">
                <Link href={"/payments/" + r.id + "/receipt"} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30">
                  <Avatar name={r.clientName} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{r.clientName}</span>
                    <span className="muted mt-0.5 block truncate text-sm">
                      <span className="font-medium text-[#148f47] dark:text-emerald-400">{r.contractNumber}</span> · {r.date}
                      {r.cashbox ? " · " + r.cashbox : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-semibold tabular-nums text-[#148f47] dark:text-emerald-400">+{rub(r.amount)}</span>
                    <span className="muted block text-xs">{r.kindLabel.toLowerCase()}</span>
                  </span>
                </Link>
                <RowMenuButton label={"Действия: оплата " + r.clientName} onClick={() => setMenuId(r.id)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter left={<>Всего: {rows.length} оплат{periodNote ? " · " + periodNote : ""}</>} right={<span className="text-[#148f47] dark:text-emerald-300">{rub(total)}</span>} />
      </ListCard>

      <ActionSheet open={!!menu} title={menu ? menu.clientName : ""} subtitle={menu ? menu.contractNumber + " · " + menu.date + " · " + rub(menu.amount) : undefined} onClose={() => setMenuId(null)}>
        {items.map((it) => (
          <SheetLink key={it.label} item={it} onDone={() => setMenuId(null)} />
        ))}
      </ActionSheet>
    </div>
  );
}
