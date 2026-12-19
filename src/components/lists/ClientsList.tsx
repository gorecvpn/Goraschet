"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ActionSheet, Avatar, FilterButton, ListCard, ListEmpty, ListFooter, Pill, PillRow, PillSelect, RowMenuButton, SearchBox,
  SheetLink, SortButton, copyText, csvCell, dealsWord, downloadCsv, matchQuery, rub, useToast, type SheetItem,
} from "./ListKit";

export type ClientRow = {
  id: string;
  name: string;
  phone: string;
  phoneFmt: string;
  address: string;
  passport: string;
  createdAt: string;
  cabinet: string;
  deals: number;
  active: number;
  remaining: number;
  overdue: number;
  blacklisted: boolean;
  guarantor: boolean;
};

type Tab = "all" | "active" | "black";
type Sort = "debt" | "name" | "new";
type Role = "all" | "buyer" | "guarantor";

export function ClientsList({
  rows: all, initialQ = "", initialTab = "all", canManage, canBlacklist, removeFromBlacklist,
}: {
  rows: ClientRow[];
  initialQ?: string;
  initialTab?: string;
  canManage: boolean;
  canBlacklist: boolean;
  removeFromBlacklist: (id: string) => Promise<void>;
}) {
  const [q, setQ] = useState(initialQ);
  const [tab, setTab] = useState<Tab>(initialTab === "black" ? "black" : initialTab === "active" ? "active" : "all");
  const [role, setRole] = useState<Role>("all");
  const [sort, setSort] = useState<Sort>("debt");
  const [onlyLate, setOnlyLate] = useState(initialTab === "overdue");
  const [menuId, setMenuId] = useState<string | null>(null);
  const { toast, node } = useToast();

  const counts = {
    all: all.length,
    active: all.filter((r) => r.active > 0).length,
    black: all.filter((r) => r.blacklisted).length,
  };

  const rows = useMemo(() => {
    return all
      .filter((r) => {
        if (!matchQuery(q, [r.name, r.phone, r.phoneFmt, r.address, r.passport])) return false;
        if (tab === "black") return r.blacklisted;
        if (tab === "active" && r.active === 0) return false;
        if (onlyLate && r.overdue <= 0) return false;
        if (role === "buyer" && r.deals === 0) return false;
        if (role === "guarantor" && !r.guarantor) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === "name") return a.name.localeCompare(b.name, "ru");
        if (sort === "new") return b.createdAt.localeCompare(a.createdAt);
        return b.remaining - a.remaining || a.name.localeCompare(b.name, "ru");
      });
  }, [all, q, tab, role, sort, onlyLate]);

  const sumRemaining = rows.reduce((s, r) => s + r.remaining, 0);
  const menu = all.find((r) => r.id === menuId) ?? null;

  const menuItems: SheetItem[] = menu
    ? [
        { label: "Открыть карточку", href: "/clients/" + menu.id, icon: "👤" },
        ...(canManage ? [{ label: "Новый договор", href: "/contracts/new?clientId=" + menu.id, icon: "📄" }] : []),
        { label: "Позвонить", href: "tel:+" + menu.phone, external: true, icon: "✆", hint: menu.phoneFmt },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + menu.phone, external: true, icon: "💬" },
        { label: "Открыть кабинет клиента", href: menu.cabinet, external: true, icon: "🔗" },
        {
          label: "Скопировать ссылку на кабинет",
          icon: "📋",
          onClick: async () => {
            toast((await copyText(menu.cabinet)) ? "Ссылка скопирована" : "Не удалось скопировать");
            setMenuId(null);
          },
        },
        ...(canManage
          ? menu.blacklisted
            ? canBlacklist
              ? [{
                  label: "Убрать из чёрного списка",
                  icon: "✅",
                  onClick: () => {
                    setMenuId(null);
                    void removeFromBlacklist(menu.id);
                  },
                }]
              : []
            : [{ label: "В чёрный список…", href: "/blacklist?fullName=" + encodeURIComponent(menu.name) + "&phone=" + encodeURIComponent(menu.phone) + (menu.passport ? "&passport=" + encodeURIComponent(menu.passport) : ""), icon: "⛔", hint: "С подтверждением согласия клиента" }]
          : []),
      ]
    : [];

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Имя, телефон, адрес" />
        <FilterButton active={onlyLate} onClick={() => setOnlyLate((v) => !v)} label="Только с просрочкой" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "debt", label: "По долгу" },
            { value: "name", label: "По имени" },
            { value: "new", label: "Сначала новые" },
          ]}
        />
      </div>
      <PillRow>
        <Pill active={tab === "all"} onClick={() => setTab("all")} count={counts.all}>Все</Pill>
        <Pill active={tab === "active"} onClick={() => setTab("active")} count={counts.active}>Активные</Pill>
        <Pill active={tab === "black"} onClick={() => setTab("black")} count={counts.black}>Чёрный список</Pill>
        <span className="mx-0.5 h-6 w-px shrink-0 bg-[#0f2d1e]/10 dark:bg-emerald-400/15" />
        <PillSelect
          value={role}
          onChange={setRole}
          options={[
            { value: "all", label: "Все роли" },
            { value: "buyer", label: "Покупатели" },
            { value: "guarantor", label: "Поручители" },
          ]}
        />
        {onlyLate && (
          <button type="button" onClick={() => setOnlyLate(false)} className="h-9 shrink-0 rounded-full bg-amber-100 px-3 text-sm font-medium text-amber-800 dark:bg-amber-900/45 dark:text-amber-300">
            Только с просрочкой ✕
          </button>
        )}
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Клиентов не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center">
                <Link href={"/clients/" + r.id} className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30">
                  <Avatar name={r.name} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{r.name}</span>
                    <span className="muted mt-0.5 block truncate text-sm">
                      {r.phoneFmt} · {r.deals} {dealsWord(r.deals)}
                      {r.blacklisted ? " · ч/с" : ""}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className={"block text-[15px] font-semibold tabular-nums " + (r.overdue > 0 ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-white")}>
                      {rub(r.remaining)}
                    </span>
                    <span className={"block text-xs " + (r.overdue > 0 ? "text-rose-500 dark:text-rose-400" : "muted")}>{r.overdue > 0 ? "просрочка" : "долг"}</span>
                  </span>
                </Link>
                <RowMenuButton label={"Действия: " + r.name} onClick={() => setMenuId(r.id)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter
          left={
            <>
              Всего: {rows.length}
              <button
                type="button"
                className="ml-3 font-medium text-[#148f47] hover:underline dark:text-emerald-400"
                onClick={() =>
                  downloadCsv("klienty.csv", [
                    "ФИО;Телефон;Договоров;Остаток долга;Просрочено",
                    ...rows.map((r) => [r.name, r.phoneFmt, r.deals, (r.remaining / 100).toFixed(2).replace(".", ","), (r.overdue / 100).toFixed(2).replace(".", ",")].map(csvCell).join(";")),
                  ])
                }
              >
                Скачать CSV
              </button>
            </>
          }
          right={<>Остаток: {rub(sumRemaining)}</>}
        />
      </ListCard>

      <ActionSheet open={!!menu} title={menu?.name ?? ""} subtitle={menu?.phoneFmt} onClose={() => setMenuId(null)}>
        {menuItems.map((it) => (
          <SheetLink key={it.label} item={it} onDone={() => setMenuId(null)} />
        ))}
      </ActionSheet>
      {node}
    </div>
  );
}
