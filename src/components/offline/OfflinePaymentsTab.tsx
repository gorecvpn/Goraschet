"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  createOfflineCashboxTxOp,
  createOfflinePaymentOp,
} from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import { PageHeader } from "@/components/ui";
import {
  Avatar,
  FilterButton,
  ListCard,
  ListEmpty,
  ListFooter,
  Pill,
  PillRow,
  RowMenu,
  SearchBox,
  SortButton,
  matchQuery,
  rub,
  type SheetItem,
} from "@/components/lists/ListKit";
import {
  CASH_TX_LABELS,
  MONTHS_RU_SHORT,
  formatIsoDateRu,
  lastEditedLabelFor,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

type PayKind = "ALL" | "REGULAR" | "DOWN_PAYMENT" | "EARLY_PAYOFF";
type PaySort = "new" | "old" | "sum" | "name";
type PayView = "table" | "calendar";

function kindLabelRu(kind: string): string {
  if (kind === "DOWN_PAYMENT") return "первый взнос";
  if (kind === "EARLY_PAYOFF") return "досрочное";
  return "платёж";
}

export function OfflinePaymentsTab({
  ctx,
  preselectedContractId,
  preselectedAmount,
  forceOpenForm,
  onPreselectConsumed,
}: {
  ctx: OfflineViewCtx;
  preselectedContractId: string | null;
  preselectedAmount: number | null;
  forceOpenForm?: boolean;
  onPreselectConsumed: () => void;
}) {
  const {
    snapshot,
    enqueueOp,
    showNotice,
    downloadCsv,
    openContractDetail,
    openClientDetail,
  } = ctx;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const today = todayLocalIso();
  const monthStart = today.slice(0, 8) + "01";

  const [showForm, setShowForm] = useState(Boolean(forceOpenForm || preselectedContractId));
  const [view, setView] = useState<PayView>("table");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<PayKind>("ALL");
  const [sort, setSort] = useState<PaySort>("new");
  const [showFilters, setShowFilters] = useState(false);
  const [fromDate, setFromDate] = useState(monthStart);
  const [toDate, setToDate] = useState(today);
  const [cashboxFilter, setCashboxFilter] = useState("");

  // Payment form state
  const [contractId, setContractId] = useState(preselectedContractId ?? "");
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [amountStr, setAmountStr] = useState(
    preselectedAmount && preselectedAmount > 0 ? String(Math.round(preselectedAmount / 100)) : "",
  );
  const [paidAt, setPaidAt] = useState(today);
  const [comment, setComment] = useState("");

  // Calendar month state
  const [calMonth, setCalMonth] = useState(today.slice(0, 7));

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
        `Оплата ${formatRub(amount)} по договору ${prefix}${selectedContract?.number ?? ""} сохранена`,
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

  const periodFiltered = useMemo(() => {
    return (snapshot.recentPayments ?? []).filter((p) => {
      if (fromDate && p.date < fromDate) return false;
      if (toDate && p.date > toDate) return false;
      if (cashboxFilter && p.cashboxId !== cashboxFilter) return false;
      return matchQuery(q, [p.clientName, `${prefix}${p.contractNumber}`, String(p.contractNumber), p.cashboxName ?? ""]);
    });
  }, [snapshot.recentPayments, fromDate, toDate, cashboxFilter, q, prefix]);

  const counts = useMemo(
    () => ({
      ALL: periodFiltered.length,
      REGULAR: periodFiltered.filter((r) => r.kind === "REGULAR").length,
      DOWN_PAYMENT: periodFiltered.filter((r) => r.kind === "DOWN_PAYMENT").length,
      EARLY_PAYOFF: periodFiltered.filter((r) => r.kind === "EARLY_PAYOFF").length,
    }),
    [periodFiltered],
  );

  const rows = useMemo(() => {
    const f = kind === "ALL" ? periodFiltered : periodFiltered.filter((r) => r.kind === kind);
    return [...f].sort((a, b) => {
      if (sort === "old") return a.date.localeCompare(b.date);
      if (sort === "sum") return b.amount - a.amount;
      if (sort === "name") return a.clientName.localeCompare(b.clientName, "ru");
      return b.date.localeCompare(a.date);
    });
  }, [periodFiltered, kind, sort]);

  const total = useMemo(() => rows.reduce((s, r) => s + r.amount, 0), [rows]);

  // Calendar data for calMonth
  const calendarDays = useMemo(() => {
    const [y, m] = calMonth.split("-").map(Number);
    const first = new Date(Date.UTC(y, m - 1, 1));
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const startOffset = (first.getUTCDay() + 6) % 7; // Mon=0
    const byDate = new Map<string, { sum: number; count: number }>();
    for (const p of snapshot.recentPayments ?? []) {
      if (p.date.slice(0, 7) !== calMonth) continue;
      const cur = byDate.get(p.date) ?? { sum: 0, count: 0 };
      cur.sum += p.amount;
      cur.count += 1;
      byDate.set(p.date, cur);
    }
    const cells: ({ day: number; iso: string; sum: number; count: number } | null)[] = [];
    for (let i = 0; i < startOffset; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${calMonth}-${String(d).padStart(2, "0")}`;
      const stat = byDate.get(iso) ?? { sum: 0, count: 0 };
      cells.push({ day: d, iso, sum: stat.sum, count: stat.count });
    }
    return cells;
  }, [calMonth, snapshot.recentPayments]);

  const shiftCalMonth = (delta: number) => {
    const [y, m] = calMonth.split("-").map(Number);
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setCalMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`);
  };

  const tabs: [PayKind, string][] = [
    ["ALL", "Все"],
    ["REGULAR", "Очередные"],
    ["DOWN_PAYMENT", "Первый взнос"],
    ["EARLY_PAYOFF", "Досрочные"],
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Оплаты"
        subtitle={`${formatIsoDateRu(fromDate)} — ${formatIsoDateRu(toDate)}`}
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

      {/* Payment submit form */}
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

      {/* Search + Filter + Sort */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Клиент, № договора, касса" />
          <FilterButton active={showFilters} onClick={() => setShowFilters((v) => !v)} label="Период и касса" />
          <SortButton
            value={sort}
            onChange={setSort}
            options={[
              { value: "new", label: "Сначала новые" },
              { value: "old", label: "Сначала старые" },
              { value: "sum", label: "По сумме" },
              { value: "name", label: "По клиенту" },
            ]}
          />
        </div>

        {showFilters && (
          <div className="card grid gap-2 !p-3 sm:grid-cols-3">
            <label className="block">
              <span className="label">С даты</span>
              <input type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">По дату</span>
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
          </div>
        )}

        {/* Filter pills + Таблица | Календарь segmented toggle */}
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <PillRow>
              {tabs.map(([k, l]) => (
                <Pill key={k} active={kind === k} onClick={() => setKind(k)} count={counts[k]}>
                  {l}
                </Pill>
              ))}
            </PillRow>
          </div>
          <div className="inline-flex shrink-0 rounded-full bg-[#e6f3ec] p-1 text-xs font-semibold dark:bg-emerald-950/70">
            <button
              type="button"
              onClick={() => setView("table")}
              className={
                "rounded-full px-3 py-1 transition " +
                (view === "table"
                  ? "bg-white text-[#0d2118] shadow-sm dark:bg-[#193026] dark:text-white"
                  : "text-[#567164] dark:text-emerald-100/65")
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
                  ? "bg-white text-[#0d2118] shadow-sm dark:bg-[#193026] dark:text-white"
                  : "text-[#567164] dark:text-emerald-100/65")
              }
            >
              Календарь
            </button>
          </div>
        </div>

        {/* Table View */}
        {view === "table" ? (
          <ListCard>
            {rows.length === 0 ? (
              <ListEmpty>Оплат за период нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {rows.map((p) => {
                  const contract = contractById.get(p.contractId);
                  const lastEdited = lastEditedLabelFor(snapshot, "Payment", p.id);
                  const num = prefix + p.contractNumber;
                  const items: SheetItem[] = [
                    { label: "Открыть договор " + num, icon: "📄", onClick: () => openContractDetail(p.contractId) },
                    ...(contract
                      ? [{ label: "Карточка клиента", icon: "👤", onClick: () => openClientDetail(contract.clientId) }]
                      : []),
                  ];
                  return (
                    <div key={p.id} className="flex items-center">
                      <button
                        type="button"
                        onClick={() => openContractDetail(p.contractId)}
                        className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                      >
                        <Avatar name={p.clientName} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-center gap-1.5">
                            <span className="truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">
                              {p.clientName}
                            </span>
                            {p.id.startsWith("local-") && (
                              <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                                В очереди
                              </span>
                            )}
                          </span>
                          <span className="muted mt-0.5 block truncate text-sm">
                            <span className="font-medium text-[#148f47] dark:text-emerald-400">{num}</span> ·{" "}
                            {formatIsoDateRu(p.date)}
                            {p.cashboxName ? " · " + p.cashboxName : ""}
                          </span>
                          {lastEdited && (
                            <span className="mt-0.5 block truncate text-[11px] text-[#567164] dark:text-emerald-200/55">
                              {lastEdited}
                            </span>
                          )}
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-[15px] font-semibold tabular-nums text-[#148f47] dark:text-emerald-400">
                            +{rub(p.amount)}
                          </span>
                          <span className="muted block text-xs">{kindLabelRu(p.kind)}</span>
                        </span>
                      </button>
                      <RowMenu
                        label={"Действия: оплата " + p.clientName}
                        title={p.clientName}
                        subtitle={`${num} · ${formatIsoDateRu(p.date)} · ${rub(p.amount)}`}
                        items={items}
                      />
                    </div>
                  );
                })}
              </div>
            )}
            <ListFooter
              left={<>Всего: {rows.length} оплат</>}
              right={<span className="text-[#148f47] dark:text-emerald-300">{rub(total)}</span>}
            />
          </ListCard>
        ) : (
          /* Calendar View */
          <div className="card space-y-3">
            <div className="flex items-center justify-between">
              <button type="button" onClick={() => shiftCalMonth(-1)} className="btn-sec btn-sm rounded-full px-3">
                ←
              </button>
              <div className="text-sm font-bold capitalize text-[#0d2118] dark:text-white">
                {MONTHS_RU_SHORT[parseInt(calMonth.slice(5, 7), 10) - 1]} {calMonth.slice(0, 4)}
              </div>
              <button type="button" onClick={() => shiftCalMonth(1)} className="btn-sec btn-sm rounded-full px-3">
                →
              </button>
            </div>
            <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-semibold text-[#567164]">
              {["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"].map((d) => (
                <div key={d} className="py-1">
                  {d}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {calendarDays.map((cell, i) =>
                cell ? (
                  <div
                    key={cell.iso}
                    className={
                      "min-h-[52px] rounded-xl border p-1.5 text-left transition " +
                      (cell.sum > 0
                        ? "border-emerald-200 bg-[#ecfdf3] dark:border-emerald-800/60 dark:bg-emerald-950/45"
                        : "border-[#0f2d1e]/[0.06] bg-white/60 dark:border-emerald-400/10 dark:bg-[#0d1914]/40")
                    }
                  >
                    <div className="text-[11px] font-semibold text-[#0d2118] dark:text-white">{cell.day}</div>
                    {cell.sum > 0 && (
                      <div className="mt-0.5 truncate text-[10px] font-bold text-[#148f47] dark:text-emerald-300">
                        +{Math.round(cell.sum / 100).toLocaleString("ru-RU")}
                      </div>
                    )}
                  </div>
                ) : (
                  <div key={"empty-" + i} />
                ),
              )}
            </div>
          </div>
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
