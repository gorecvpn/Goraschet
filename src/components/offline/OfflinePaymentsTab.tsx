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
  buildPaymentDeskFromSnapshot,
  buildPaymentReceiptFromSnapshot,
  buildPaymentRowsFromSnapshot,
} from "@/lib/offlineViewAdapters";
import { PaymentReceiptView } from "@/components/views/PaymentReceiptView";
import { PaymentCashierView, type CashierDone, type CashierOfflineInput } from "@/components/views/PaymentCashierView";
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
  forceOpenForm,
  initialView,
  initialCalMonth,
  initialReceiptId,
  onClearReceipt,
  closeCashierTick,
  onPreselectConsumed,
}: {
  ctx: OfflineViewCtx;
  preselectedContractId: string | null;
  preselectedAmount?: number | null;
  forceOpenForm?: boolean;
  initialView?: PayView;
  initialCalMonth?: string;
  initialReceiptId?: string | null;
  onClearReceipt?: () => void;
  closeCashierTick?: number;
  onPreselectConsumed: () => void;
}) {
  const { snapshot, enqueueOp, downloadCsv } = ctx;
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const today = todayLocalIso();
  const monthStart = today.slice(0, 8) + "01";

  const [showCashier, setShowCashier] = useState(Boolean(forceOpenForm || preselectedContractId));
  const [cashierInitial, setCashierInitial] = useState<string | undefined>(preselectedContractId ?? undefined);
  const [cashierKey, setCashierKey] = useState(0);
  const [view, setView] = useState<PayView>(initialView ?? "table");
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [cashboxFilter, setCashboxFilter] = useState("");
  const [calMonth, setCalMonth] = useState(initialCalMonth ?? today.slice(0, 7));
  const [receiptId, setReceiptId] = useState<string | null>(initialReceiptId ?? null);

  useEffect(() => {
    if (closeCashierTick) {
      setShowCashier(false);
      setCashierInitial(undefined);
    }
  }, [closeCashierTick]);

  useEffect(() => {
    setReceiptId(initialReceiptId ?? null);
    if (initialReceiptId) setShowCashier(false);
  }, [initialReceiptId]);

  useEffect(() => {
    if (initialView) setView(initialView);
  }, [initialView]);

  useEffect(() => {
    if (initialCalMonth && /^\d{4}-\d{2}$/.test(initialCalMonth)) {
      setCalMonth(initialCalMonth);
    }
  }, [initialCalMonth]);

  useEffect(() => {
    if (preselectedContractId) {
      setCashierInitial(preselectedContractId);
      setCashierKey((k) => k + 1);
      setShowCashier(true);
      onPreselectConsumed();
    } else if (forceOpenForm) {
      setCashierInitial(undefined);
      setCashierKey((k) => k + 1);
      setShowCashier(true);
      onPreselectConsumed();
    }
  }, [preselectedContractId, forceOpenForm, onPreselectConsumed]);

  const contractById = useMemo(
    () => new Map(snapshot.contracts.map((c) => [c.id, c])),
    [snapshot.contracts],
  );
  const deskContracts = useMemo(
    () => buildPaymentDeskFromSnapshot(snapshot, today),
    [snapshot, today],
  );
  const cashboxes = useMemo(
    () => snapshot.cashboxes.map((b) => ({ id: b.id, name: b.name })),
    [snapshot.cashboxes],
  );

  async function handleOfflinePayment(input: CashierOfflineInput): Promise<CashierDone | null> {
    const c = contractById.get(input.contractId);
    const box = snapshot.cashboxes.find((b) => b.id === input.cashboxId);
    const op = createOfflinePaymentOp({
      contractId: input.contractId,
      cashboxId: input.cashboxId,
      amount: input.amount,
      paidAt: input.paidAt,
      comment: input.comment,
      contractNumber: c?.number,
      clientName: c?.clientName,
      cashboxName: box?.name,
    });
    const ok = await enqueueOp(
      op,
      "Оплата " + formatRub(input.amount) + " по договору " + prefix + (c?.number ?? "") + " сохранена",
    );
    if (!ok) return null;
    setCashierInitial(undefined);
    return {
      paymentId: "local-pay-" + op.opId,
      contractId: input.contractId,
      amount: input.amount,
      clientName: c?.clientName ?? "",
      contractLabel: prefix + (c?.number ?? ""),
    };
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

  if (showCashier && snapshot.canTakePayments) {
    return (
      <PaymentCashierView
        key={cashierKey}
        contracts={deskContracts}
        initial={cashierInitial}
        cashboxes={cashboxes}
        today={today}
        onSubmitOffline={handleOfflinePayment}
        onCloseOffline={() => {
          setShowCashier(false);
          setCashierInitial(undefined);
        }}
      />
    );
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
                onClick={() => {
                  setCashierInitial(undefined);
                  setCashierKey((k) => k + 1);
                  setShowCashier(true);
                }}
                className="btn rounded-full px-4"
              >
                + Принять оплату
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

