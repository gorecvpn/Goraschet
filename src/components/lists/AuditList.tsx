"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ListCard, ListEmpty, ListFooter, PillRow, PillSelect, SearchBox, matchQuery } from "./ListKit";
import type { AuditEntityCategory } from "@/lib/audit";

export type AuditRow = {
  id: string;
  createdAtLabel: string;
  actorId: string;
  actorName: string;
  actionLabel: string;
  category: Exclude<AuditEntityCategory, "all">;
  href: string | null;
  detailsText: string;
};

const CATEGORY_OPTIONS: { value: AuditEntityCategory; label: string }[] = [
  { value: "all", label: "Все разделы" },
  { value: "contract", label: "Договоры" },
  { value: "payment", label: "Платежи" },
  { value: "tariff", label: "Тарифы" },
  { value: "client", label: "Клиенты" },
  { value: "settings", label: "Настройки и бэкапы" },
  { value: "other", label: "Прочее" },
];

export function AuditList({
  rows: all,
  users,
  initialUser = "",
  initialCategory = "all",
}: {
  rows: AuditRow[];
  users: { id: string; name: string }[];
  initialUser?: string;
  initialCategory?: string;
}) {
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState(initialUser);
  const [category, setCategory] = useState<string>(initialCategory || "all");

  const rows = useMemo(
    () =>
      all.filter((l) => {
        if (userId && l.actorId !== userId) return false;
        if (category !== "all" && l.category !== category) return false;
        return matchQuery(q, [l.actionLabel, l.actorName, l.detailsText, l.createdAtLabel]);
      }),
    [all, userId, category, q],
  );

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Действие, сотрудник или подробности" />
      </div>

      <PillRow>
        <PillSelect
          value={category}
          onChange={setCategory}
          options={CATEGORY_OPTIONS}
        />
        {users.length > 0 && (
          <PillSelect
            value={userId}
            onChange={setUserId}
            options={[{ value: "", label: "Все сотрудники" }, ...users.map((u) => ({ value: u.id, label: u.name }))]}
          />
        )}
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Записей нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((l) => (
              <div key={l.id} className="flex items-start justify-between gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">
                    {l.href ? (
                      <Link className="link" href={l.href}>
                        {l.actionLabel}
                      </Link>
                    ) : (
                      l.actionLabel
                    )}
                  </div>
                  {l.detailsText && (
                    <div className="muted mt-0.5 break-words text-xs">{l.detailsText}</div>
                  )}
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-xs font-medium text-[#0d2118] dark:text-white">{l.actorName}</div>
                  <div className="muted text-xs">{l.createdAtLabel}</div>
                </div>
              </div>
            ))}
          </div>
        )}
        <ListFooter left={"Записей на странице: " + rows.length} />
      </ListCard>
    </div>
  );
}
