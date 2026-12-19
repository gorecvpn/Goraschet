"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, matchQuery, rub, type SheetItem,
} from "./ListKit";

export type ApplicationRow = {
  id: string;
  createdAtLabel: string;
  createdAtMs: number;
  fullName: string;
  phone: string;
  phoneFmt: string;
  productName: string;
  price: number;
  termMonths: number;
  monthly: number;
  score: number | null;
  sourceLabel: string;
  status: string;
  statusLabel: string;
  statusTone: "slate" | "green" | "red" | "amber" | "blue";
};

type Tab = "OPEN" | "NEW" | "APPROVED" | "CONTRACTED" | "REJECTED" | "ALL";
type Sort = "new" | "price" | "score";

const BADGE_CLS: Record<ApplicationRow["statusTone"], string> = {
  slate: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300",
  red: "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  blue: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
};

const OPEN_STATUSES = new Set(["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED"]);

export function ApplicationsList({
  rows: all,
  initialStatus = "OPEN",
}: {
  rows: ApplicationRow[];
  initialStatus?: string;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>(
    initialStatus === "NEW" || initialStatus === "APPROVED" || initialStatus === "CONTRACTED" || initialStatus === "REJECTED" || initialStatus === "ALL"
      ? initialStatus
      : "OPEN",
  );
  const [sort, setSort] = useState<Sort>("new");
  const [menu, setMenu] = useState<ApplicationRow | null>(null);

  const inTab = (a: ApplicationRow, t: Tab) => {
    if (t === "ALL") return true;
    if (t === "OPEN") return OPEN_STATUSES.has(a.status);
    return a.status === t;
  };

  const counts = useMemo(
    () => ({
      OPEN: all.filter((a) => inTab(a, "OPEN")).length,
      NEW: all.filter((a) => inTab(a, "NEW")).length,
      APPROVED: all.filter((a) => inTab(a, "APPROVED")).length,
      CONTRACTED: all.filter((a) => inTab(a, "CONTRACTED")).length,
      REJECTED: all.filter((a) => inTab(a, "REJECTED")).length,
      ALL: all.length,
    }),
    [all],
  );

  const rows = useMemo(() => {
    const f = all.filter((a) => inTab(a, tab) && matchQuery(q, [a.fullName, a.phone, a.phoneFmt, a.productName, a.statusLabel]));
    return f.sort((a, b) => {
      if (sort === "price") return b.price - a.price;
      if (sort === "score") return (b.score ?? -1) - (a.score ?? -1);
      return b.createdAtMs - a.createdAtMs;
    });
  }, [all, tab, q, sort]);

  const waDigits = (p: string) => {
    const d = p.replace(/D/g, "");
    return d.length === 11 && d.startsWith("8") ? "7" + d.slice(1) : d;
  };

  const menuItems = (a: ApplicationRow): SheetItem[] => {
    const items: SheetItem[] = [
      { label: "Открыть заявку", href: "/applications/" + a.id, icon: "📄" },
    ];
    if (a.phone) {
      const digits = waDigits(a.phone);
      items.push(
        { label: "Позвонить", hint: a.phoneFmt, href: "tel:+" + digits, external: true, icon: "📞" },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + digits, external: true, icon: "💬" },
      );
    }
    return items;
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="ФИО, телефон или товар" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "new", label: "Сначала новые" },
            { value: "price", label: "По сумме" },
            { value: "score", label: "По скорингу" },
          ]}
        />
      </div>

      <PillRow>
        <Pill active={tab === "OPEN"} onClick={() => setTab("OPEN")} count={counts.OPEN}>В работе</Pill>
        <Pill active={tab === "NEW"} onClick={() => setTab("NEW")} count={counts.NEW}>Новые</Pill>
        <Pill active={tab === "APPROVED"} onClick={() => setTab("APPROVED")} count={counts.APPROVED}>Одобрены</Pill>
        <Pill active={tab === "CONTRACTED"} onClick={() => setTab("CONTRACTED")} count={counts.CONTRACTED}>Оформлены</Pill>
        <Pill active={tab === "REJECTED"} onClick={() => setTab("REJECTED")} count={counts.REJECTED}>Отказ</Pill>
        <Pill active={tab === "ALL"} onClick={() => setTab("ALL")} count={counts.ALL}>Все</Pill>
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Заявок не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((a) => (
              <div key={a.id} className="flex items-center">
                <Link
                  href={"/applications/" + a.id}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                >
                  <Avatar name={a.fullName} tone={a.status === "REJECTED" ? "red" : "default"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">{a.fullName}</span>
                      {a.score != null && (
                        <span
                          className={
                            "shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums " +
                            (a.score >= 70
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                              : a.score >= 40
                                ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                                : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300")
                          }
                        >
                          {a.score}
                        </span>
                      )}
                    </div>
                    <div className="muted truncate text-xs">
                      {a.productName} · {a.termMonths} мес. · {a.phoneFmt} · {a.createdAtLabel}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[15px] font-semibold text-[#0d2118] dark:text-white">{rub(a.price)}</div>
                    <span className={"mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium " + BADGE_CLS[a.statusTone]}>
                      {a.statusLabel}
                    </span>
                  </div>
                </Link>
                <RowMenuButton label={"Действия: " + a.fullName} onClick={() => setMenu(a)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter
          left={"Заявок: " + rows.length}
          right={rub(rows.reduce((s, a) => s + a.price, 0))}
        />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.fullName ?? ""}
        subtitle={menu ? menu.productName + " · " + rub(menu.price) + " · " + menu.statusLabel : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>
    </div>
  );
}
