"use client";

import { useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import {
  createOfflineInvestorCreateOp,
  createOfflineProductCreateOp,
  createOfflineSupplierCreateOp,
} from "@/lib/offlineSyncPure";
import { formatRub, parsePercentBp, parseRub } from "@/lib/money";
import type { OfflineViewCtx } from "./offlineHelpers";

export function OfflineInvestorsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const investors = snapshot.investors ?? [];
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [shareStr, setShareStr] = useState(String((snapshot.org?.investorDefaultShareBp ?? 7000) / 100));
  const [notes, setNotes] = useState("");
  const [autoProfit, setAutoProfit] = useState(false);
  const [autoReturns, setAutoReturns] = useState(true);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineInvestorCreateOp({
        name,
        phone,
        email,
        profitShareBp: parsePercentBp(shareStr),
        notes,
        autoReinvestProfit: autoProfit,
        autoReinvestReturns: autoReturns,
      });
      const ok = await enqueueOp(op, `Инвестор «${name.trim()}» добавлен`);
      if (ok) {
        setShowForm(false);
        setName("");
        setPhone("");
        setEmail("");
        setNotes("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка добавления инвестора");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Инвесторы ({investors.length})</h1>
          <p className="text-xs text-slate-500">Вложения, доли прибыли и активный портфель</p>
        </div>
        {isOwner && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn px-3.5 py-2 text-xs">
            {showForm ? "Скрыть форму" : "+ Новый инвестор"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Имя / ФИО *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Телефон</span>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Email</span>
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Доля в прибыли, %</span>
            <input inputMode="decimal" value={shareStr} onChange={(e) => setShareStr(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Заметки</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
          </label>
          <div className="sm:col-span-2 flex flex-wrap gap-4 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={autoReturns} onChange={(e) => setAutoReturns(e.target.checked)} className="accent-emerald-600" />
              Автореинвест возвратов
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={autoProfit} onChange={(e) => setAutoProfit(e.target.checked)} className="accent-emerald-600" />
              Автореинвест прибыли
            </label>
          </div>
          <div className="sm:col-span-2">
            <button type="submit" className="btn px-4 py-2 text-xs">Добавить инвестора</button>
          </div>
        </form>
      )}

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {investors.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Инвесторов пока нет</p>
        ) : (
          investors.map((inv) => (
            <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="font-semibold text-slate-900 dark:text-emerald-50">
                  {inv.name} <span className="text-xs font-normal text-slate-500">· доля {inv.profitShareBp / 100}%</span>
                </div>
                <div className="text-xs text-slate-500">
                  {inv.phone || "Без телефона"} · Договоров: {inv.contractsCount}
                </div>
              </div>
              <div className="text-right text-xs">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">Портфель: {formatRub(inv.activePortfolio)}</div>
                <div className="text-slate-500">Сальдо: {formatRub(inv.invested)}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineProductsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const canFinance = snapshot.permissions?.canSeeFinance ?? false;
  const [q, setQ] = useState("");
  const [showForm, setShowForm] = useState(false);

  const [name, setName] = useState("");
  const [priceStr, setPriceStr] = useState("");
  const [purchaseStr, setPurchaseStr] = useState("");
  const [sku, setSku] = useState("");
  const [stockStr, setStockStr] = useState("");
  const [description, setDescription] = useState("");
  const [inStorefront, setInStorefront] = useState(true);

  const filtered = useMemo(() => {
    const list = snapshot.products ?? [];
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (p) =>
        p.name.toLowerCase().includes(s) ||
        (p.sku ?? "").toLowerCase().includes(s) ||
        (p.description ?? "").toLowerCase().includes(s),
    );
  }, [snapshot.products, q]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineProductCreateOp({
        name,
        price: parseRub(priceStr),
        purchasePrice: canFinance && purchaseStr.trim() ? parseRub(purchaseStr) : 0,
        sku,
        stock: stockStr.trim() ? Math.max(0, Number(stockStr) || 0) : null,
        description,
        inStorefront,
      });
      const ok = await enqueueOp(op, `Товар «${name.trim()}» добавлен на склад`);
      if (ok) {
        setShowForm(false);
        setName("");
        setPriceStr("");
        setPurchaseStr("");
        setSku("");
        setStockStr("");
        setDescription("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка добавления товара");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">
            Товары и склад ({(snapshot.products ?? []).length})
          </h1>
          <p className="text-xs text-slate-500">Каталог товаров, остатки и закупочные цены</p>
        </div>
        {canManage && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn px-3.5 py-2 text-xs">
            {showForm ? "Скрыть форму" : "+ Новый товар"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Название товара *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Цена продажи, ₽ *</span>
            <input required inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} className="input" />
          </label>
          {canFinance && (
            <label className="block">
              <span className="label">Закупочная цена, ₽</span>
              <input inputMode="decimal" value={purchaseStr} onChange={(e) => setPurchaseStr(e.target.value)} className="input" />
            </label>
          )}
          <label className="block">
            <span className="label">Артикул (SKU)</span>
            <input value={sku} onChange={(e) => setSku(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Остаток, шт.</span>
            <input type="number" min={0} value={stockStr} onChange={(e) => setStockStr(e.target.value)} className="input" placeholder="Без учёта" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Описание</span>
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="input" />
          </label>
          <label className="sm:col-span-2 flex items-center gap-2 text-xs">
            <input type="checkbox" checked={inStorefront} onChange={(e) => setInStorefront(e.target.checked)} className="accent-emerald-600" />
            Показывать на витрине
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="btn px-4 py-2 text-xs">Сохранить товар</button>
          </div>
        </form>
      )}

      <SearchBox value={q} onChange={setQ} placeholder="Поиск по названию, артикулу..." />

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Товаров не найдено</p>
        ) : (
          filtered.map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="truncate font-medium text-slate-900 dark:text-emerald-50">{p.name}</div>
                <div className="text-xs text-slate-500">
                  {p.sku ? `SKU: ${p.sku} · ` : ""}
                  {p.stock !== null ? `Остаток: ${p.stock} шт.` : "Без остатка"}
                  {canFinance && p.purchasePrice ? ` · Закупка: ${formatRub(p.purchasePrice)}` : ""}
                </div>
              </div>
              <span className="shrink-0 font-bold text-emerald-700 dark:text-emerald-300">{formatRub(p.price)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineSuppliersTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const suppliers = snapshot.suppliers ?? [];
  const [showForm, setShowForm] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [notes, setNotes] = useState("");

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const op = createOfflineSupplierCreateOp({ name, phone, notes });
      const ok = await enqueueOp(op, `Поставщик «${name.trim()}» добавлен`);
      if (ok) {
        setShowForm(false);
        setName("");
        setPhone("");
        setNotes("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка добавления поставщика");
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Поставщики ({suppliers.length})</h1>
          <p className="text-xs text-slate-500">Список поставщиков и расчёты по закупкам</p>
        </div>
        {isOwner && (
          <button type="button" onClick={() => setShowForm((v) => !v)} className="btn px-3.5 py-2 text-xs">
            {showForm ? "Скрыть форму" : "+ Новый поставщик"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Название / Имя *</span>
            <input required value={name} onChange={(e) => setName(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Телефон</span>
            <input type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Заметки</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="btn px-4 py-2 text-xs">Сохранить поставщика</button>
          </div>
        </form>
      )}

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {suppliers.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Поставщиков пока нет</p>
        ) : (
          suppliers.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div>
                <div className="font-medium text-slate-900 dark:text-emerald-50">{s.name}</div>
                <div className="text-xs text-slate-500">{s.phone || "Без телефона"}{s.notes ? ` · ${s.notes}` : ""}</div>
              </div>
              <div className="text-right text-xs">
                <div className="text-slate-400">Долг</div>
                <div className="font-bold text-slate-900 dark:text-emerald-50">{formatRub(s.debt)}</div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineShowcaseTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, showNotice } = ctx;
  const org = snapshot.org;
  const url = org?.code ? `https://goraschet.ru/s/${org.code}` : "—";

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Витрина</h1>
        <p className="text-xs text-slate-500">Публичная страница заявок на рассрочку для клиентов</p>
      </div>
      <div className="card space-y-3 p-4 text-sm">
        <div className="flex items-center justify-between">
          <span className="text-slate-500">Статус витрины</span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${org?.storefrontEnabled ? "bg-emerald-100 text-emerald-700" : "bg-slate-100 text-slate-600"}`}>
            {org?.storefrontEnabled ? "Включена" : "Выключена"}
          </span>
        </div>
        <div>
          <div className="text-xs text-slate-500">Заголовок</div>
          <div className="font-medium">{org?.storefrontTitle || org?.name || "—"}</div>
        </div>
        {org?.storefrontText && (
          <div>
            <div className="text-xs text-slate-500">Описание</div>
            <div className="text-xs text-slate-700 dark:text-emerald-100/80">{org.storefrontText}</div>
          </div>
        )}
        <div>
          <div className="text-xs text-slate-500">Ссылка для клиентов</div>
          <div className="mt-1 flex items-center gap-2">
            <code className="flex-1 truncate rounded-xl bg-emerald-50 px-3 py-2 text-xs dark:bg-emerald-950/50">{url}</code>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(url).then(() => showNotice("ok", "Ссылка скопирована"));
              }}
              className="btn-sec px-3 py-2 text-xs"
            >
              Копировать
            </button>
          </div>
        </div>
        <div className="text-xs text-slate-500">
          Товаров на витрине: {(snapshot.products ?? []).filter((p) => p.inStorefront).length}
        </div>
      </div>
    </div>
  );
}
