"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { ListCard, ListEmpty, ListFooter, PillRow, PillSelect, SearchBox, matchQuery } from "./ListKit";

export type AuditRow = {
  id: string;
  createdAtLabel: string;
  actorId: string;
  actorName: string;
  actionLabel: string;
  href: string | null;
  detailsText: string;
};

export function AuditList({
  rows: all,
  users,
  initialUser = "",
}: {
  rows: AuditRow[];
  users: { id: string; name: string }[];
  initialUser?: string;
}) {
  const [q, setQ] = useState("");
  const [userId, setUserId] = useState(initialUser);

  const rows = useMemo(
    () =>
      all.filter((l) => {
        if (userId && l.actorId !== userId) return false;
        return matchQuery(q, [l.actionLabel, l.actorName, l.detailsText, l.createdAtLabel]);
      }),
    [all, userId, q],
  );

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Действие, сотрудник или подробности" />
      </div>

      {users.length > 0 && (
        <PillRow>
          <PillSelect
            value={userId}
            onChange={setUserId}
            options={[{ value: "", label: "Все сотрудники" }, ...users.map((u) => ({ value: u.id, label: u.name }))]}
          />
        </PillRow>
      )}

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
                    <div className="muted truncate font-mono text-xs">{l.detailsText}</div>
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
