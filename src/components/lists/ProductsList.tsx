"use client";
import { useMemo, useState } from "react";
import {
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, matchQuery, rub, type SheetItem,
} from "./ListKit";
import { SubmitButton } from "@/components/SubmitButton";

export type ProductRow = {
  id: string;
  name: string;
  sku: string;
  description: string;
  price: number;
  purchasePrice: number;
  stock: number | null;
  inStorefront: boolean;
  active: boolean;
};

type Tab = "all" | "active" | "storefront" | "instock" | "archive";
type Sort = "name" | "price_desc" | "price_asc" | "stock";

export function ProductsList({
  rows: all,
  owner,
  updateProduct,
}: {
  rows: ProductRow[];
  owner: boolean;
  updateProduct: (id: string, fd: FormData) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("active");
  const [sort, setSort] = useState<Sort>("name");
  const [menu, setMenu] = useState<ProductRow | null>(null);
  const [editing, setEditing] = useState<ProductRow | null>(null);

  const counts = useMemo(
    () => ({
      all: all.length,
      active: all.filter((p) => p.active).length,
      storefront: all.filter((p) => p.active && p.inStorefront).length,
      instock: all.filter((p) => p.active && (p.stock == null || p.stock > 0)).length,
      archive: all.filter((p) => !p.active).length,
    }),
    [all],
  );

  const rows = useMemo(() => {
    const f = all.filter((p) => {
      if (tab === "active" && !p.active) return false;
      if (tab === "storefront" && !(p.active && p.inStorefront)) return false;
      if (tab === "instock" && !(p.active && (p.stock == null || p.stock > 0))) return false;
      if (tab === "archive" && p.active) return false;
      return matchQuery(q, [p.name, p.sku, p.description]);
    });
    return f.sort((a, b) => {
      if (sort === "price_desc") return b.price - a.price;
      if (sort === "price_asc") return a.price - b.price;
      if (sort === "stock") return (b.stock ?? -1) - (a.stock ?? -1);
      return a.name.localeCompare(b.name, "ru");
    });
  }, [all, tab, q, sort]);

  const menuItems = (p: ProductRow): SheetItem[] => [
    {
      label: "Редактировать товар",
      icon: "✏️",
      onClick: () => {
        setMenu(null);
        setEditing(p);
      },
    },
    { label: "Оформить договор", href: "/contracts/new", icon: "📝" },
    { label: "Открыть витрину", href: "/showcase", icon: "🛍" },
  ];

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Название, артикул или описание" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "name", label: "По названию" },
            { value: "price_desc", label: "Сначала дорогие" },
            { value: "price_asc", label: "Сначала дешёвые" },
            { value: "stock", label: "По остатку" },
          ]}
        />
      </div>

      <PillRow>
        <Pill active={tab === "active"} onClick={() => setTab("active")} count={counts.active}>Активные</Pill>
        <Pill active={tab === "storefront"} onClick={() => setTab("storefront")} count={counts.storefront}>На витрине</Pill>
        <Pill active={tab === "instock"} onClick={() => setTab("instock")} count={counts.instock}>В наличии</Pill>
        <Pill active={tab === "archive"} onClick={() => setTab("archive")} count={counts.archive}>Архив</Pill>
        <Pill active={tab === "all"} onClick={() => setTab("all")} count={counts.all}>Все</Pill>
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Товаров не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((p) => (
              <div key={p.id} className={"flex items-center " + (p.active ? "" : "opacity-60")}>
                <button
                  type="button"
                  onClick={() => setEditing(p)}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                >
                  <Avatar name={p.name} tone={p.active ? "default" : "red"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">{p.name}</span>
                      {p.active && p.inStorefront && (
                        <span className="shrink-0 rounded-full bg-sky-50 px-1.5 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                          витрина
                        </span>
                      )}
                      {!p.active && (
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          архив
                        </span>
                      )}
                    </div>
                    <div className="muted truncate text-xs">
                      {[
                        p.sku || null,
                        p.stock != null ? p.stock + " шт." : null,
                        p.description || null,
                      ]
                        .filter(Boolean)
                        .join(" · ") || "Без описания"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[15px] font-semibold text-[#0d2118] dark:text-white">{rub(p.price)}</div>
                    {owner && p.purchasePrice > 0 && (
                      <div className="muted text-xs">зак. {rub(p.purchasePrice)}</div>
                    )}
                  </div>
                </button>
                <RowMenuButton label={"Действия: " + p.name} onClick={() => setMenu(p)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter left={"Товаров: " + rows.length} />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.name ?? ""}
        subtitle={menu ? rub(menu.price) + (menu.stock != null ? " · " + menu.stock + " шт." : "") : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>

      <ActionSheet
        open={Boolean(editing)}
        title={editing ? "Редактировать: " + editing.name : ""}
        onClose={() => setEditing(null)}
      >
        {editing && (
          <form
            action={updateProduct.bind(null, editing.id)}
            onSubmit={() => setEditing(null)}
            className="space-y-3 border-t border-[#0f2d1e]/[0.06] px-4 pt-3 pb-2 dark:border-emerald-400/10"
          >
            <div>
              <label className="label">Название *</label>
              <input name="name" defaultValue={editing.name} required className="input" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Цена продажи, ₽ *</label>
                <input name="price" defaultValue={(editing.price / 100).toString()} inputMode="decimal" required className="input" />
              </div>
              {owner && (
                <div>
                  <label className="label">Закупочная, ₽</label>
                  <input name="purchasePrice" defaultValue={(editing.purchasePrice / 100).toString()} inputMode="decimal" className="input" />
                </div>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Артикул / категория</label>
                <input name="sku" defaultValue={editing.sku} className="input" />
              </div>
              <div>
                <label className="label">Остаток, шт.</label>
                <input name="stock" type="number" min="0" defaultValue={editing.stock ?? ""} className="input" />
              </div>
            </div>
            <div>
              <label className="label">Описание</label>
              <input name="description" defaultValue={editing.description} className="input" />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="inStorefront" defaultChecked={editing.inStorefront} /> Показывать на витрине
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="active" defaultChecked={editing.active} /> Активен
            </label>
            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
          </form>
        )}
      </ActionSheet>
    </div>
  );
}
