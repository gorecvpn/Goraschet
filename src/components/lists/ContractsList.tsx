"use client";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";
import { ListRowLink,
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, matchQuery, rub, type SheetItem,
} from "./ListKit";

export type ContractRow = {
  id: string;
  number: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  product: string;
  status: "ACTIVE" | "CLOSED" | "CANCELLED";
  statusLabel: string;
  total: number;
  collected: number;
  remaining: number;
  overdueAmount: number;
  overdueDays: number;
  nextDue: string | null;
  nextAmount: number;
  createdAt: string;
  stage: string | null;
  manager: string | null;
};

type Status = "ACTIVE" | "OVERDUE" | "CLOSED" | "CANCELLED" | "ALL";
type Sort = "new" | "left" | "name" | "late";

export function ContractsList({
  rows: all, initialQ = "", initialStatus = "ACTIVE", canPay, boardHref, viewSwitch,
}: {
  rows: ContractRow[];
  initialQ?: string;
  initialStatus?: string;
  canPay: boolean;
  boardHref: string;
  viewSwitch?: ReactNode;
}) {
  const [q, setQ] = useState(initialQ);
  const [status, setStatus] = useState<Status>((["ACTIVE", "OVERDUE", "CLOSED", "CANCELLED", "ALL"] as string[]).includes(initialStatus) ? (initialStatus as Status) : "ACTIVE");
  const [sort, setSort] = useState<Sort>("new");
  const [menuId, setMenuId] = useState<string | null>(null);

  const searched = useMemo(() => all.filter((r) => matchQuery(q, [r.number, r.clientName, r.product, r.clientPhone])), [all, q]);
  const counts = {
    ACTIVE: searched.filter((r) => r.status === "ACTIVE").length,
    OVERDUE: searched.filter((r) => r.status === "ACTIVE" && r.overdueAmount > 0).length,
    CLOSED: searched.filter((r) => r.status === "CLOSED").length,
    CANCELLED: searched.filter((r) => r.status === "CANCELLED").length,
    ALL: searched.length,
  };
  const rows = useMemo(() => {
    const f =
      status === "ALL"
        ? searched
        : status === "OVERDUE"
          ? searched.filter((r) => r.status === "ACTIVE" && r.overdueAmount > 0)
          : searched.filter((r) => r.status === status);
    return [...f].sort((a, b) => {
      if (sort === "left") return b.remaining - a.remaining;
      if (sort === "name") return a.clientName.localeCompare(b.clientName, "ru");
      if (sort === "late") return b.overdueDays - a.overdueDays || b.remaining - a.remaining;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [searched, status, sort]);

  const sumTotal = rows.reduce((a, r) => a + r.total, 0);
  const sumRemaining = rows.reduce((a, r) => a + r.remaining, 0);
  const menu = all.find((r) => r.id === menuId) ?? null;

  const items: SheetItem[] = menu
    ? [
        { label: "Открыть договор", href: "/contracts/" + menu.id, icon: "📄" },
        { label: "Карточка клиента", href: "/clients/" + menu.clientId, icon: "👤" },
        ...(canPay && menu.status === "ACTIVE" && menu.remaining > 0 ? [{ label: "Принять оплату", href: "/payments/new?contractId=" + menu.id, icon: "💵" }] : []),
        { label: "Открыть PDF договора", href: "/api/contracts/" + menu.id + "/pdf?inline=1", external: true, icon: "🖨️" },
        { label: "Позвонить клиенту", href: "tel:+" + menu.clientPhone, external: true, icon: "✆" },
      ]
    : [];

  const tabs: [Status, string][] = [
    ["ACTIVE", "Действующие"],
    ["OVERDUE", "С просрочкой"],
    ["CLOSED", "Закрытые"],
    ["CANCELLED", "Отменённые"],
    ["ALL", "Все"],
  ];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="№ договора, клиент, товар" />
        <Link
          href={boardHref}
          aria-label="Доска стадий"
          title="Доска стадий"
          className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.06] bg-white text-[#355245] shadow-[0_4px_16px_rgba(15,45,30,0.04)] transition hover:bg-[#f4fbf7] dark:border-emerald-400/[0.10] dark:bg-[#121f1a]/95 dark:text-emerald-100 dark:hover:bg-emerald-950/60"
        >
          <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
            <rect x="3" y="4" width="5" height="16" rx="1.5" />
            <rect x="10" y="4" width="5" height="11" rx="1.5" />
            <rect x="17" y="4" width="4" height="7" rx="1.5" />
          </svg>
        </Link>
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "new", label: "Сначала новые" },
            { value: "left", label: "По остатку" },
            { value: "late", label: "По просрочке" },
            { value: "name", label: "По клиенту" },
          ]}
        />
      </div>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <PillRow>
            {tabs.map(([k, l]) => (
              <Pill key={k} active={status === k} onClick={() => setStatus(k)} count={counts[k]}>
                {l}
              </Pill>
            ))}
          </PillRow>
        </div>
        {viewSwitch}
      </div>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Договоров нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => {
              const pct = r.total > 0 ? Math.min(100, Math.round((r.collected * 100) / r.total)) : 0;
              const late = r.status === "ACTIVE" && r.overdueAmount > 0;
              return (
                <div key={r.id} className="flex items-center">
                  <ListRowLink href={"/contracts/" + r.id} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30">
                    <Avatar name={r.clientName} tone={late ? "red" : "default"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{r.clientName}</span>
                      <span className="muted mt-0.5 block truncate text-sm">
                        <span className="font-medium text-[#148f47] dark:text-emerald-400">{r.number}</span> · {r.product}
                        {r.nextDue && r.status === "ACTIVE" ? " · след. " + r.nextDue : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className={"block text-[15px] font-semibold tabular-nums " + (late ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-white")}>
                        {rub(r.status === "ACTIVE" ? r.remaining : r.total)}
                      </span>
                      <span className="mt-0.5 flex items-center justify-end gap-1.5 text-xs">
                        {late ? (
                          <span className="text-rose-500 dark:text-rose-400">просрочка {r.overdueDays} дн.</span>
                        ) : r.status === "ACTIVE" ? (
                          <>
                            <span className="h-1 w-10 overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
                              <span className="block h-full rounded-full bg-[#21a038]" style={{ width: pct + "%" }} />
                            </span>
                            <span className="muted">{pct}%</span>
                          </>
                        ) : (
                          <span className="muted">{r.statusLabel.toLowerCase()}</span>
                        )}
                      </span>
                    </span>
                  </ListRowLink>
                  <RowMenuButton label={"Действия: " + r.number} onClick={() => setMenuId(r.id)} />
                </div>
              );
            })}
          </div>
        )}
        <ListFooter
          left={
            <>
              Всего: {rows.length} · сумма договоров {rub(sumTotal)}
            </>
          }
          right={<>Остаток: {rub(sumRemaining)}</>}
        />
      </ListCard>

      <ActionSheet open={!!menu} title={menu ? menu.number + " · " + menu.clientName : ""} subtitle={menu?.product} onClose={() => setMenuId(null)}>
        {items.map((it) => (
          <SheetLink key={it.label} item={it} onDone={() => setMenuId(null)} />
        ))}
      </ActionSheet>
    </div>
  );
}
