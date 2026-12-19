"use client";
import { useMemo, useState, useTransition } from "react";
import {
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, RowMenuButton, SearchBox,
  SheetLink, matchQuery, rub, type SheetItem,
} from "./ListKit";

export type BlacklistRow = {
  id: string;
  createdAtLabel: string;
  fullName: string;
  phone: string;
  phoneFmt: string;
  passport: string;
  reason: string;
  amountDue: number;
};

export function BlacklistList({
  rows: all,
  removeFromBlacklist,
}: {
  rows: BlacklistRow[];
  removeFromBlacklist: (id: string) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [menu, setMenu] = useState<BlacklistRow | null>(null);
  const [, startTransition] = useTransition();

  const rows = useMemo(
    () => all.filter((e) => matchQuery(q, [e.fullName, e.phone, e.phoneFmt, e.passport, e.reason])),
    [all, q],
  );

  const waDigits = (p: string) => {
    const d = p.replace(/D/g, "");
    return d.length === 11 && d.startsWith("8") ? "7" + d.slice(1) : d;
  };

  const menuItems = (e: BlacklistRow): SheetItem[] => {
    const items: SheetItem[] = [];
    if (e.phone) {
      const digits = waDigits(e.phone);
      items.push(
        { label: "Позвонить", hint: e.phoneFmt, href: "tel:+" + digits, external: true, icon: "📞" },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + digits, external: true, icon: "💬" },
      );
    }
    items.push({
      label: "Убрать из чёрного списка",
      danger: true,
      icon: "🗑",
      onClick: () => {
        if (!window.confirm("Удалить запись (например, долг погашен)?")) return;
        setMenu(null);
        startTransition(() => {
          void removeFromBlacklist(e.id);
        });
      },
    });
    return items;
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="ФИО, телефон, паспорт или причина" />
      </div>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Записей нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((e) => (
              <div key={e.id} className="flex items-center">
                <div className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1">
                  <Avatar name={e.fullName || "?"} tone="red" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">
                      {e.fullName || "Без имени"}
                    </div>
                    <div className="muted truncate text-xs">
                      {[e.phoneFmt || null, e.passport || null, e.reason].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    {e.amountDue > 0 ? (
                      <div className="text-[15px] font-semibold text-rose-600 dark:text-rose-400">{rub(e.amountDue)}</div>
                    ) : (
                      <div className="muted text-xs">—</div>
                    )}
                    <div className="muted text-xs">{e.createdAtLabel}</div>
                  </div>
                </div>
                <RowMenuButton label={"Действия: " + (e.fullName || "запись")} onClick={() => setMenu(e)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter left={"Записей: " + rows.length} />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.fullName || "Запись в ЧС"}
        subtitle={menu ? [menu.phoneFmt, menu.reason].filter(Boolean).join(" · ") : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>
    </div>
  );
}
