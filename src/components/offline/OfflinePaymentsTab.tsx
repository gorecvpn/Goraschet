"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createOfflineCashboxTxOp,
  createOfflinePaymentOp,
} from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import { PageHeader, Card } from "@/components/ui";
import { ListCard, ListEmpty, SearchBox } from "@/components/lists/ListKit";
import { PaymentsList } from "@/components/lists/PaymentsList";
import { PaymentsCalendar } from "@/components/PaymentsCalendar";
import {
  buildCalendarItemsFromSnapshot,
  buildPaymentReceiptFromSnapshot,
  buildPaymentRowsFromSnapshot,
} from "@/lib/offlineViewAdapters";
import { PaymentReceiptView } from "@/components/views/PaymentReceiptView";
import {
  CASH_TX_LABELS,
  formatIsoDateRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

type PayView = "table" | "calendar";

export function OfflinePaymentsTab({
  ctx,
  preselectedContractId,
  preselectedAmount,
  forceOpenForm,
  initialView,
  initialCalMonth,
  initialReceiptId,
  onClearReceipt,
  onPreselectConsumed,
}: {
  ctx: OfflineViewCtx;
  preselectedContractId: string | null;
  preselectedAmount: number | null;
  forceOpenForm?: boolean;
  initialView?: PayView;
  initialCalMonth?: string;
  initialReceiptId?: string | null;
  onClearReceipt?: () => void;
  onPreselectConsumed: () => void;
}) {
  const { snapshot, enqueueOp, showNotice, downloadCsv } = ctx;
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const today = todayLocalIso();
  const monthStart = today.slice(0, 8) + "01";

  const [showForm, setShowForm] = useState(Boolean(forceOpenForm || preselectedContractId));
  const [view, setView] = useState<PayView>(initialView ?? "table");
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [cashboxFilter, setCashboxFilter] = useState("");
  const [calMonth, setCalMonth] = useState(initialCalMonth ?? today.slice(0, 7));
  const [receiptId, setReceiptId] = useState<string | null>(initialReceiptId ?? null);

  useEffect(() => {
    setReceiptId(initialReceiptId ?? null);
  }, [initialReceiptId]);

  useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (initialCalMonth && /^\d{4}-\d{2}$/.test(initialCalMonth)) {
      setCalMonth(initialCalMonth);
    }
  }, [initialCalMonth]);

  // Payment form state
  const [contractId, setContractId] = useState(preselectedContractId ?? "");
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [amountStr, setAmountStr] = useState(
    preselectedAmount && preselectedAmount > 0 ? String(Math.round(preselectedAmount / 100)) : "",
  );
  const [paidAt, setPaidAt] = useState(today);
  const [comment, setComment] = useState("");

  const activeContracts = useMemo(
    () => snapshot.contracts.filter((c) => c.status === "ACTIVE"),
    [snapshot.contracts],
  );
  const contractById = useMemo(
    () => new Map(snapshot.contracts.map((c) => [c.id, c])),
    [snapshot.contracts],
  );

  useEffect(() => {
    if (preselectedContractId) {
      setContractId(preselectedContractId);
      if (preselectedAmount && preselectedAmount > 0) {
        setAmountStr(String(Math.round(preselectedAmount / 100)));
      }
      setShowForm(true);
      onPreselectConsumed();
    } else if (forceOpenForm) {
      setShowForm(true);
      onPreselectConsumed();
    }
  }, [preselectedContractId, preselectedAmount, forceOpenForm, onPreselectConsumed]);

  const selectedContract = contractById.get(contractId) ?? null;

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
        "Оплата " + formatRub(amount) + " по договору " + prefix + (selectedContract?.number ?? "") + " сохранена",
      );
      if (ok) {
        setAmountStr("");
        setComment("");
        setShowForm(false);
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка сохранения оплаты");
    }
  }

  const rows = useMemo(
    () => buildPaymentRowsFromSnapshot(snapshot, { from: fromDate, to: toDate, cashboxId: cashboxFilter || undefined }),
    [snapshot, fromDate, toDate, cashboxFilter],
  );

  const [calYear, calMonthNum] = calMonth.split("-").map((x) => parseInt(x, 10));
  const calItems = useMemo(
    () => buildCalendarItemsFromSnapshot(snapshot, calMonth),
    [snapshot, calMonth],
  );

  const viewSwitch = (
    <div className="inline-flex rounded-full bg-[#e6f3ec] p-0.5 text-xs font-medium dark:bg-emerald-950/70">
      <button
        type="button"
        onClick={() => setView("table")}
        className={
          "rounded-full px-3 py-1 transition " +
          (view === "table"
            ? "bg-white text-[#0d2118] shadow-sm dark:bg-emerald-900 dark:text-white"
            : "text-[#4a6658] hover:text-[#0d2118] dark:text-emerald-200/70")
        }
      >
        Таблица
      </button>
      <button
        type="button"
        onClick={() => setView("calendar")}
        className={
          "rounded-full px-3 py-1 transition " +
          (view === "calendar"
            ? "bg-white text-[#0d2118] shadow-sm dark:bg-emerald-900 dark:text-white"
            : "text-[#4a6658] hover:text-[#0d2118] dark:text-emerald-200/70")
        }
      >
        Календарь
      </button>
    </div>
  );

  const filtersNode = (
    <div className="grid gap-2 sm:grid-cols-4">
      <label className="block">
        <span className="label">С</span>
        <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input" />
      </label>
      <label className="block">
        <span className="label">По</span>
        <input type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} className="input" />
      </label>
      <label className="block">
        <span className="label">Касса</span>
        <select value={cashboxFilter} onChange={(e) => setCashboxFilter(e.target.value)} className="input">
          <option value="">Все кассы</option>
          {snapshot.cashboxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
      </label>
      <div className="flex items-end">
        <button
          type="button"
          onClick={() => {
            setFromDate(monthStart);
            setToDate(today);
            setCashboxFilter("");
          }}
          className="btn-sec w-full"
        >
          Сбросить
        </button>
      </div>
    </div>
  );

  if (receiptId) {
    const receiptData = buildPaymentReceiptFromSnapshot(snapshot, receiptId);
    const closeReceipt = () => {
      setReceiptId(null);
      onClearReceipt?.();
    };
    if (!receiptData) {
      return (
        <div className="space-y-4">
          <div className="no-print flex flex-wrap gap-2">
            <button type="button" onClick={closeReceipt} className="btn-sec">
              ← К оплатам
            </button>
          </div>
          <Card>
            <div className="py-6 text-center text-sm text-[#4a6658] dark:text-emerald-200/70">
              Квитанция не найдена в локальном снимке. Обновите данные при подключении к сети.
            </div>
          </Card>
        </div>
      );
    }
    return <PaymentReceiptView data={receiptData} onBack={closeReceipt} />;
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Оплаты"
        subtitle={formatIsoDateRu(fromDate) + " — " + formatIsoDateRu(toDate)}
        actions={
          <>
            {snapshot.canTakePayments && (
              <button
                type="button"
                onClick={() => setShowForm((v) => !v)}
                className="btn rounded-full px-4"
              >
                {showForm ? "Скрыть" : "+ Принять оплату"}
              </button>
            )}
            <button
              type="button"
              onClick={() => downloadCsv("payments")}
              className="btn-sec rounded-full px-4"
            >
              Excel
            </button>
          </>
        }
      />

      {showForm && snapshot.canTakePayments && (
        <form onSubmit={onSubmit} className="card space-y-3">
          <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Приём оплаты</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="label">Договор *</span>
              <select
                value={contractId}
                onChange={(e) => {
                  const id = e.target.value;
                  setContractId(id);
                  const c = contractById.get(id);
                  if (c && !amountStr) {
                    const suggested = c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount || c.remainingAmount;
                    if (suggested > 0) setAmountStr(String(Math.round(suggested / 100)));
                  }
                }}
                className="input"
                required
              >
                <option value="">Выберите договор</option>
                {activeContracts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {prefix}
                    {c.number} · {c.clientName} · {c.productName} (ост. {formatRub(c.remainingAmount)})
                  </option>
                ))}
              </select>
            </label>

            {selectedContract && (
              <div className="sm:col-span-2 flex flex-wrap gap-2">
                {selectedContract.nextDueAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(String(Math.round(selectedContract.nextDueAmount / 100)))}
                    className="btn-sec btn-sm rounded-full"
                  >
                    Ближайший: {formatRub(selectedContract.nextDueAmount)}
                  </button>
                )}
                {selectedContract.overdueAmount > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmountStr(String(Math.round(selectedContract.overdueAmount / 100)))}
                    className="btn-sec btn-sm rounded-full text-rose-600"
                  >
                    Просрочка: {formatRub(selectedContract.overdueAmount)}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAmountStr(String(Math.round(selectedContract.remainingAmount / 100)))}
                  className="btn-sec btn-sm rounded-full"
                >
                  Весь остаток: {formatRub(selectedContract.remainingAmount)}
                </button>
              </div>
            )}

            <label className="block">
              <span className="label">Сумма, ₽ *</span>
              <input
                inputMode="decimal"
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                className="input"
                placeholder="5000"
                required
              />
            </label>
            <label className="block">
              <span className="label">Касса *</span>
              <select value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input" required>
                {snapshot.cashboxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="label">Дата</span>
              <input type="date" value={paidAt} onChange={(e) => setPaidAt(e.target.value)} className="input" required />
            </label>
            <label className="block">
              <span className="label">Комментарий</span>
              <input value={comment} onChange={(e) => setComment(e.target.value)} className="input" placeholder="Необязательно" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn-sec rounded-full px-4">
              Отмена
            </button>
            <button type="submit" className="btn rounded-full px-5">
              Принять оплату
            </button>
          </div>
        </form>
      )}

      {view === "calendar" ? (
        <div className="space-y-3">
          <div className="flex justify-end">{viewSwitch}</div>
          <Card>
            <PaymentsCalendar
              year={calYear}
              month={calMonthNum}
              todayIso={today}
              items={calItems}
              canPay={snapshot.canTakePayments}
            />
          </Card>
        </div>
      ) : (
        <PaymentsList
          rows={rows}
          filters={filtersNode}
          viewSwitch={viewSwitch}
          periodNote={formatIsoDateRu(fromDate) + " — " + formatIsoDateRu(toDate)}
        />
      )}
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
      <PageHeader title="Кассы" subtitle={`Итого в кассах: ${formatRub(totalCash)}`} />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {snapshot.cashboxes.map((b) => (
          <div key={b.id} className="card">
            <div className="muted text-xs font-medium">{b.name}</div>
            <div className="mt-1.5 text-2xl font-bold text-[#148f47] dark:text-emerald-300">
              {formatRub(b.balance)}
            </div>
          </div>
        ))}
      </div>

      {snapshot.canTakePayments && snapshot.cashboxes.length > 0 && (
        <form onSubmit={onSubmit} className="card grid gap-3 sm:grid-cols-2">
          <h2 className="sm:col-span-2 text-base font-bold text-[#0d2118] dark:text-white">
            Приход / расход по кассе
          </h2>
          <label className="block">
            <span className="label">Касса *</span>
            <select value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input">
              {snapshot.cashboxes.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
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
            <button type="submit" className="btn rounded-full px-5">
              Сохранить операцию
            </button>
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
      <PageHeader title="Движение денег" subtitle={`Журнал операций по всем кассам (${filtered.length})`} />

      <div className="flex flex-wrap gap-2">
        <select value={boxFilter} onChange={(e) => setBoxFilter(e.target.value)} className="input max-w-xs">
          <option value="">Все кассы</option>
          {snapshot.cashboxes.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <div className="flex-1 min-w-[200px]">
          <SearchBox value={q} onChange={setQ} placeholder="Поиск по комментарию, категории, типу..." />
        </div>
      </div>

      <ListCard>
        {filtered.length === 0 ? (
          <ListEmpty>Операций не найдено</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {filtered.map((t) => (
              <div key={t.id} className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    {CASH_TX_LABELS[t.type] ?? t.type}
                    {t.category ? ` · ${t.category}` : ""}
                  </div>
                  <div className="muted truncate text-xs">
                    {formatIsoDateRu(t.date)} · {t.cashboxName ?? boxNames.get(t.cashboxId) ?? "Касса"}
                    {t.note ? ` · ${t.note}` : ""}
                  </div>
                </div>
                <span
                  className={
                    "shrink-0 text-sm font-bold tabular-nums " +
                    (t.amount >= 0 ? "text-[#148f47] dark:text-emerald-300" : "text-rose-600 dark:text-rose-400")
                  }
                >
                  {t.amount >= 0 ? "+" : ""}
                  {formatRub(t.amount)}
                </span>
              </div>
            ))}
          </div>
        )}
      </ListCard>
    </div>
  );
}

