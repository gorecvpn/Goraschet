"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ActionSheet, Avatar, FilterButton, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, matchQuery, rub, type SheetItem,
} from "./ListKit";
import { SubmitButton } from "@/components/SubmitButton";

export type SupplierOp = {
  id: string;
  dateLabel: string;
  text: string;
  amount: number;
  href: string | null;
};

export type SupplierRow = {
  id: string;
  name: string;
  phone: string;
  phoneFmt: string;
  notes: string;
  archived: boolean;
  purchased: number;
  paid: number;
  debt: number;
  ops: SupplierOp[];
};

type Tab = "active" | "archive";
type Sort = "debt" | "purchased" | "name";

export function SuppliersList({
  rows: all,
  boxes,
  today,
  initialTab = "active",
  saveSupplier,
  paySupplier,
}: {
  rows: SupplierRow[];
  boxes: { id: string; name: string }[];
  today: string;
  initialTab?: string;
  saveSupplier: (id: string | null, fd: FormData) => Promise<void>;
  paySupplier: (id: string, fd: FormData) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>(initialTab === "archive" ? "archive" : "active");
  const [onlyDebt, setOnlyDebt] = useState(false);
  const [sort, setSort] = useState<Sort>("debt");
  const [menu, setMenu] = useState<SupplierRow | null>(null);
  const [paying, setPaying] = useState<SupplierRow | null>(null);
  const [editing, setEditing] = useState<SupplierRow | null>(null);
  const [history, setHistory] = useState<SupplierRow | null>(null);

  const counts = useMemo(
    () => ({
      active: all.filter((r) => !r.archived).length,
      archive: all.filter((r) => r.archived).length,
    }),
    [all],
  );

  const rows = useMemo(() => {
    const f = all.filter((r) => {
      if (tab === "archive" ? !r.archived : r.archived) return false;
      if (onlyDebt && r.debt <= 0) return false;
      return matchQuery(q, [r.name, r.phone, r.phoneFmt, r.notes]);
    });
    return f.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "ru");
      if (sort === "purchased") return b.purchased - a.purchased;
      return b.debt - a.debt || a.name.localeCompare(b.name, "ru");
    });
  }, [all, tab, onlyDebt, q, sort]);

  const totalDebt = useMemo(() => rows.reduce((s, r) => s + Math.max(0, r.debt), 0), [rows]);

  const waDigits = (p: string) => {
    const d = p.replace(/D/g, "");
    return d.length === 11 && d.startsWith("8") ? "7" + d.slice(1) : d;
  };

  const menuItems = (r: SupplierRow): SheetItem[] => {
    const items: SheetItem[] = [
      {
        label: "Оплатить поставщику",
        hint: r.debt > 0 ? "Долг " + rub(r.debt) : undefined,
        icon: "💸",
        onClick: () => {
          setMenu(null);
          setPaying(r);
        },
      },
      {
        label: "История операций",
        hint: r.ops.length + " записей",
        icon: "📜",
        onClick: () => {
          setMenu(null);
          setHistory(r);
        },
      },
      {
        label: "Редактировать",
        icon: "✏️",
        onClick: () => {
          setMenu(null);
          setEditing(r);
        },
      },
    ];
    if (r.phone) {
      const digits = waDigits(r.phone);
      items.push(
        { label: "Позвонить", hint: r.phoneFmt, href: "tel:+" + digits, external: true, icon: "📞" },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + digits, external: true, icon: "💬" },
      );
    }
    return items;
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Название, телефон или заметка" />
        <FilterButton active={onlyDebt} onClick={() => setOnlyDebt((v) => !v)} label="Только с долгом" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "debt", label: "По долгу" },
            { value: "purchased", label: "По закупкам" },
            { value: "name", label: "По имени" },
          ]}
        />
      </div>

      <PillRow>
        <Pill active={tab === "active"} onClick={() => setTab("active")} count={counts.active}>Работаем</Pill>
        <Pill active={tab === "archive"} onClick={() => setTab("archive")} count={counts.archive}>Архив</Pill>
        {onlyDebt && (
          <button
            type="button"
            onClick={() => setOnlyDebt(false)}
            className="h-9 shrink-0 rounded-full bg-amber-100 px-3 text-sm font-medium text-amber-800 dark:bg-amber-900/45 dark:text-amber-300"
          >
            С долгом ✕
          </button>
        )}
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Поставщиков не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center">
                <button
                  type="button"
                  onClick={() => setHistory(r)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                >
                  <Avatar name={r.name} tone={r.debt > 0 ? "red" : "default"} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">{r.name}</div>
                    <div className="muted truncate text-xs">
                      {[
                        r.phoneFmt || null,
                        "зак. " + rub(r.purchased),
                        "опл. " + rub(r.paid),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    {r.debt > 0 ? (
                      <>
                        <div className="text-[15px] font-semibold text-rose-600 dark:text-rose-400">{rub(r.debt)}</div>
                        <div className="text-xs text-rose-600/80 dark:text-rose-400/80">долг</div>
                      </>
                    ) : r.debt < 0 ? (
                      <>
                        <div className="text-[15px] font-semibold text-sky-600 dark:text-sky-400">{rub(-r.debt)}</div>
                        <div className="muted text-xs">аванс</div>
                      </>
                    ) : (
                      <div className="muted text-xs font-medium">оплачено</div>
                    )}
                  </div>
                </button>
                <RowMenuButton label={"Действия: " + r.name} onClick={() => setMenu(r)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter left={"Поставщиков: " + rows.length} right={"Долг: " + rub(totalDebt)} />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.name ?? ""}
        subtitle={menu ? (menu.debt > 0 ? "Долг " + rub(menu.debt) : "Оплачено") : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>

      <ActionSheet
        open={Boolean(paying)}
        title={paying ? "Оплата: " + paying.name : ""}
        subtitle={paying && paying.debt > 0 ? "Текущий долг " + rub(paying.debt) : undefined}
        onClose={() => setPaying(null)}
      >
        {paying && (
          <form
            action={paySupplier.bind(null, paying.id)}
            onSubmit={() => setPaying(null)}
            className="space-y-3 border-t border-[#0f2d1e]/[0.06] px-4 pt-3 pb-2 dark:border-emerald-400/10"
          >
            <input name="amount" required inputMode="decimal" defaultValue={paying.debt > 0 ? String(paying.debt / 100) : ""} placeholder="Сумма, ₽" className="input" />
            <select name="cashboxId" className="input">
              {boxes.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
            <input name="date" type="date" required defaultValue={today} className="input" />
            <input name="note" placeholder="Комментарий" className="input" />
            <SubmitButton className="btn w-full">Записать оплату</SubmitButton>
          </form>
        )}
      </ActionSheet>

      <ActionSheet
        open={Boolean(editing)}
        title={editing ? "Редактировать: " + editing.name : ""}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            action={saveSupplier.bind(null, editing.id)}
            onSubmit={() => setEditing(null)}
            className="space-y-3 border-t border-[#0f2d1e]/[0.06] px-4 pt-3 pb-2 dark:border-emerald-400/10"
          >
            <input name="name" required defaultValue={editing.name} className="input" />
            <input name="phone" defaultValue={editing.phone} placeholder="Телефон" className="input" />
            <textarea name="notes" defaultValue={editing.notes} placeholder="Условия отсрочки, заметки" className="input" />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="archived" defaultChecked={editing.archived} /> В архиве
            </label>
            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
          </form>
        )}
      </ActionSheet>

      <ActionSheet
        open={Boolean(history)}
        title={history?.name ?? ""}
        subtitle={history ? [history.phoneFmt, history.notes].filter(Boolean).join(" · ") || undefined : undefined}
        onClose={() => setHistory(null)}
      >
        {history && (
          <div className="max-h-[60vh] overflow-y-auto border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/10">
            {history.ops.length === 0 ? (
              <p className="muted py-4 text-center text-sm">Операций нет</p>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
                {history.ops.map((o) => (
                  <li key={o.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium">
                        {o.href ? (
                          <Link href={o.href} className="link" onClick={() => setHistory(null)}>
                            {o.text}
                          </Link>
                        ) : (
                          o.text
                        )}
                      </div>
                      <div className="muted text-xs">{o.dateLabel}</div>
                    </div>
                    <span className="shrink-0 font-semibold tabular-nums">{rub(o.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </ActionSheet>
    </div>
  );
}
