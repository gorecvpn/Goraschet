"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import {
  createOfflineCashboxTxOp,
  createOfflinePaymentOp,
} from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import {
  CASH_TX_LABELS,
  formatIsoDateRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

export function OfflinePaymentsTab({
  ctx,
  presetContractId,
  presetAmount,
  onPresetConsumed,
}: {
  ctx: OfflineViewCtx;
  presetContractId: string | null;
  presetAmount: number | null;
  onPresetConsumed: () => void;
}) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const activeContracts = useMemo(
    () => snapshot.contracts.filter((c) => c.status === "ACTIVE"),
    [snapshot.contracts],
  );

  const [contractId, setContractId] = useState(activeContracts[0]?.id ?? "");
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [amountStr, setAmountStr] = useState("");
  const [paidAt, setPaidAt] = useState(todayLocalIso());
  const [comment, setComment] = useState("");
  const [q, setQ] = useState("");

  useEffect(() => {
    if (!presetContractId) return;
    setContractId(presetContractId);
    if (presetAmount && presetAmount > 0) {
      setAmountStr(String(Math.round(presetAmount / 100)));
    }
    onPresetConsumed();
  }, [presetContractId, presetAmount, onPresetConsumed]);

  const selectedContract = activeContracts.find((c) => c.id === contractId) ?? null;

  const filteredPayments = useMemo(() => {
    const list = snapshot.recentPayments ?? [];
    const s = q.trim().toLowerCase();
    if (!s) return list;
    return list.filter(
      (p) =>
        p.clientName.toLowerCase().includes(s) ||
        String(p.contractNumber).includes(s) ||
        (p.cashboxName ?? "").toLowerCase().includes(s) ||
        (p.note ?? "").toLowerCase().includes(s),
    );
  }, [snapshot.recentPayments, q]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const amount = parseRub(amountStr);
      const box = snapshot.cashboxes.find((b) => b.id === cashboxId);
      const op = createOfflinePaymentOp({
        contractId,
        cashboxId,
        amount,
        paidAt,
        comment,
        contractNumber: selectedContract?.number,
        clientName: selectedContract?.clientName,
        cashboxName: box?.name,
      });
      const ok = await enqueueOp(
        op,
        `Оплата ${formatRub(amount)} по договору ${prefix}${selectedContract?.number ?? ""} принята`,
      );
      if (ok) {
        setAmountStr("");
        setComment("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка приёма оплаты");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Оплаты</h1>
        <p className="text-xs text-slate-500">Приём платежей по договорам и история оплат</p>
      </div>

      {snapshot.canTakePayments && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
            Принять оплату
          </h2>

          <label className="block sm:col-span-2">
            <span className="label">Договор *</span>
            <select required value={contractId} onChange={(e) => setContractId(e.target.value)} className="input">
              <option value="">Выберите договор...</option>
              {activeContracts.map((c) => (
                <option key={c.id} value={c.id}>
                  {prefix}{c.number} · {c.clientName} · {c.productName} (ост. {formatRub(c.remainingAmount)})
                </option>
              ))}
            </select>
          </label>

          {selectedContract && (
            <div className="sm:col-span-2 flex flex-wrap gap-1.5">
              {selectedContract.nextDueAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountStr(String(Math.round(selectedContract.nextDueAmount / 100)))}
                  className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                >
                  По графику: {formatRub(selectedContract.nextDueAmount)}
                </button>
              )}
              {selectedContract.overdueAmount > 0 && (
                <button
                  type="button"
                  onClick={() => setAmountStr(String(Math.round(selectedContract.overdueAmount / 100)))}
                  className="rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-medium text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
                >
                  Просрочка: {formatRub(selectedContract.overdueAmount)}
                </button>
              )}
              <button
                type="button"
                onClick={() => setAmountStr(String(Math.round(selectedContract.remainingAmount / 100)))}
                className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs text-slate-700 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-100"
              >
                Полностью: {formatRub(selectedContract.remainingAmount)}
              </button>
            </div>
          )}

          <label className="block">
            <span className="label">Сумма, ₽ *</span>
            <input required inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="input" placeholder="5000" />
          </label>

          <label className="block">
            <span className="label">Касса *</span>
            <select required value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input">
              {snapshot.cashboxes.map((b) => (
                <option key={b.id} value={b.id}>{b.name} ({formatRub(b.balance)})</option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="label">Дата оплаты</span>
            <input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="input" />
          </label>

          <label className="block">
            <span className="label">Комментарий</span>
            <input value={comment} onChange={(e) => setComment(e.target.value)} className="input" placeholder="Наличные / перевод" />
          </label>

          <div className="sm:col-span-2">
            <button type="submit" className="btn w-full py-2.5 text-sm sm:w-auto sm:px-6">
              Принять оплату
            </button>
          </div>
        </form>
      )}

      <SearchBox value={q} onChange={setQ} placeholder="Поиск по истории оплат (клиент, номер договора, касса)..." />

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filteredPayments.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Оплат пока нет</p>
        ) : (
          filteredPayments.slice(0, 150).map((p) => (
            <div key={p.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate font-medium text-slate-900 dark:text-emerald-50">
                    {p.clientName}
                  </span>
                  {p.id.startsWith("local-") && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                      В очереди
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  {prefix}{p.contractNumber} · {formatIsoDateRu(p.date)} · {p.cashboxName ?? "Касса"}
                  {p.note ? ` · ${p.note}` : ""}
                </div>
              </div>
              <span className="shrink-0 text-sm font-bold text-emerald-700 dark:text-emerald-300">
                +{formatRub(p.amount)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export function OfflineCashboxesTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice } = ctx;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [direction, setDirection] = useState<"IN" | "OUT">(isOwner ? "IN" : "OUT");
  const [amountStr, setAmountStr] = useState("");
  const [date, setDate] = useState(todayLocalIso());
  const [category, setCategory] = useState("");
  const [note, setNote] = useState("");

  const totalCash = snapshot.cashboxes.reduce((s, b) => s + b.balance, 0);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const amount = parseRub(amountStr);
      const box = snapshot.cashboxes.find((b) => b.id === cashboxId);
      const op = createOfflineCashboxTxOp({
        cashboxId,
        cashboxName: box?.name,
        direction,
        amount,
        date,
        category,
        note,
      });
      const ok = await enqueueOp(
        op,
        `${direction === "IN" ? "Приход" : "Расход"} ${formatRub(amount)} записан`,
      );
      if (ok) {
        setAmountStr("");
        setCategory("");
        setNote("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка операции по кассе");
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Кассы</h1>
        <p className="text-xs text-slate-500">Итого в кассах: {formatRub(totalCash)}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {snapshot.cashboxes.map((b) => (
          <div key={b.id} className="card p-4">
            <div className="text-xs text-slate-500">{b.name}</div>
            <div className="mt-1 text-xl font-bold text-emerald-700 dark:text-emerald-300">
              {formatRub(b.balance)}
            </div>
          </div>
        ))}
      </div>

      {snapshot.canTakePayments && snapshot.cashboxes.length > 0 && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-sm font-semibold text-slate-900 dark:text-emerald-50">
            Приход / расход по кассе
          </h2>
          <label className="block">
            <span className="label">Касса *</span>
            <select value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input">
              {snapshot.cashboxes.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Операция</span>
            <select value={direction} onChange={(e) => setDirection(e.target.value as "IN" | "OUT")} className="input">
              {isOwner && <option value="IN">Приход (внесение)</option>}
              <option value="OUT">Расход</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Сумма, ₽ *</span>
            <input required inputMode="decimal" value={amountStr} onChange={(e) => setAmountStr(e.target.value)} className="input" placeholder="1000" />
          </label>
          <label className="block">
            <span className="label">Дата</span>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Категория</span>
            <input value={category} onChange={(e) => setCategory(e.target.value)} className="input" placeholder="Аренда / реклама / прочее" />
          </label>
          <label className="block">
            <span className="label">Комментарий</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>
          <div className="sm:col-span-2">
            <button type="submit" className="btn px-5 py-2 text-sm">Сохранить операцию</button>
          </div>
        </form>
      )}
    </div>
  );
}

export function OfflineJournalTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot } = ctx;
  const [boxFilter, setBoxFilter] = useState("");
  const [q, setQ] = useState("");

  const boxNames = useMemo(
    () => new Map(snapshot.cashboxes.map((b) => [b.id, b.name])),
    [snapshot.cashboxes],
  );

  const filtered = useMemo(() => {
    const txs = snapshot.cashboxTransactions ?? [];
    const s = q.trim().toLowerCase();
    return txs.filter((t) => {
      if (boxFilter && t.cashboxId !== boxFilter) return false;
      if (!s) return true;
      return (
        (t.note ?? "").toLowerCase().includes(s) ||
        (t.category ?? "").toLowerCase().includes(s) ||
        (CASH_TX_LABELS[t.type] ?? t.type).toLowerCase().includes(s)
      );
    });
  }, [snapshot.cashboxTransactions, boxFilter, q]);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Движение денег</h1>
        <p className="text-xs text-slate-500">Журнал операций по всем кассам ({filtered.length})</p>
      </div>

      <div className="flex flex-wrap gap-2">
        <select value={boxFilter} onChange={(e) => setBoxFilter(e.target.value)} className="input max-w-xs">
          <option value="">Все кассы</option>
          {snapshot.cashboxes.map((b) => (
            <option key={b.id} value={b.id}>{b.name}</option>
          ))}
        </select>
        <div className="flex-1 min-w-[200px]">
          <SearchBox value={q} onChange={setQ} placeholder="Поиск по комментарию, категории, типу..." />
        </div>
      </div>

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Операций не найдено</p>
        ) : (
          filtered.map((t) => (
            <div key={t.id} className="flex items-center justify-between gap-2 px-4 py-3">
              <div className="min-w-0">
                <div className="text-sm font-medium text-slate-900 dark:text-emerald-50">
                  {CASH_TX_LABELS[t.type] ?? t.type}
                  {t.category ? ` · ${t.category}` : ""}
                </div>
                <div className="truncate text-xs text-slate-500">
                  {formatIsoDateRu(t.date)} · {t.cashboxName ?? boxNames.get(t.cashboxId) ?? "Касса"}
                  {t.note ? ` · ${t.note}` : ""}
                </div>
              </div>
              <span className={`shrink-0 text-sm font-bold ${t.amount >= 0 ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600"}`}>
                {t.amount >= 0 ? "+" : ""}{formatRub(t.amount)}
              </span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
