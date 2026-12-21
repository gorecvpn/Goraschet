"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  addOneMonthIso,
  createOfflineContractCreateOp,
} from "@/lib/offlineSyncPure";
import {
  calcContract,
  formatRub,
  parsePercentBp,
  parseRub,
  type MarkupBaseT,
  type MarkupPeriodT,
} from "@/lib/money";
import { Badge, Money, PageHeader } from "@/components/ui";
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
  CONTACT_TYPE_LABELS,
  daysDeltaLabel,
  formatIsoDateRu,
  formatPhoneRu,
  lastEditedLabelFor,
  todayLocalIso,
  type OfflineContractPrefill,
  type OfflineViewCtx,
} from "./offlineHelpers";

type ContractTab = "ACTIVE" | "OVERDUE" | "CLOSED";
type ContractSort = "new" | "debt" | "name" | "num";
type DetailTab = "overview" | "schedule" | "payments" | "work";

export function OfflineContractsTab({
  ctx,
  prefill,
  onPrefillConsumed,
  initialContractId,
  onClearInitial,
}: {
  ctx: OfflineViewCtx;
  prefill: OfflineContractPrefill | null;
  onPrefillConsumed: () => void;
  initialContractId?: string | null;
  onClearInitial?: () => void;
}) {
  const {
    snapshot,
    enqueueOp,
    showNotice,
    startPaymentFor,
    printContract,
    openClientDetail,
  } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const canFinance = snapshot.permissions?.canSeeFinance ?? false;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const roundTo = snapshot.org?.roundTo ?? 100;
  const today = todayLocalIso();

  const [q, setQ] = useState("");
  const [listTab, setListTab] = useState<ContractTab>("ACTIVE");
  const [sort, setSort] = useState<ContractSort>("new");
  const [onlyOverdueFilter, setOnlyOverdueFilter] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(initialContractId ?? null);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");

  // Full ContractForm.tsx field parity
  const [clientId, setClientId] = useState("");
  const [productId, setProductId] = useState("");
  const [productName, setProductName] = useState("");
  const [productDetails, setProductDetails] = useState("");
  const [priceStr, setPriceStr] = useState("");
  const [purchasePriceStr, setPurchasePriceStr] = useState("");
  const [downStr, setDownStr] = useState("0");
  const [monthsStr, setMonthsStr] = useState("6");
  const [markupStr, setMarkupStr] = useState(String((snapshot.org?.defaultMarkupBp ?? 1500) / 100));
  const [markupBase, setMarkupBase] = useState<MarkupBaseT>("REMAINDER");
  const [markupPeriod, setMarkupPeriod] = useState<MarkupPeriodT>("TERM");
  const [tariffId, setTariffId] = useState("");
  const [startDate, setStartDate] = useState(todayLocalIso());
  const [firstDueDate, setFirstDueDate] = useState(addOneMonthIso(todayLocalIso()));
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [managerId, setManagerId] = useState("");
  const [investorId, setInvestorId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [purchaseFromCash, setPurchaseFromCash] = useState(false);
  const [purchaseCashboxId, setPurchaseCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [migratedPaidStr, setMigratedPaidStr] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (initialContractId) {
      setSelectedId(initialContractId);
      setDetailTab("overview");
      setShowForm(false);
      onClearInitial?.();
    }
  }, [initialContractId, onClearInitial]);

  useEffect(() => {
    if (!prefill) return;
    if (prefill.clientId) setClientId(prefill.clientId);
    if (prefill.price !== undefined) setPriceStr(prefill.price);
    if (prefill.down !== undefined) setDownStr(prefill.down);
    if (prefill.months !== undefined) setMonthsStr(prefill.months);
    if (prefill.markup !== undefined) setMarkupStr(prefill.markup);
    if (prefill.markupBase) setMarkupBase(prefill.markupBase);
    if (prefill.markupPeriod) setMarkupPeriod(prefill.markupPeriod);
    setSelectedId(null);
    setShowForm(true);
    onPrefillConsumed();
  }, [prefill, onPrefillConsumed]);

  function onSelectProduct(pid: string) {
    setProductId(pid);
    const prod = (snapshot.products ?? []).find((p) => p.id === pid);
    if (prod) {
      setProductName(prod.name);
      setPriceStr(String(prod.price / 100));
      if (prod.purchasePrice) setPurchasePriceStr(String(prod.purchasePrice / 100));
      if (prod.description) setProductDetails(prod.description);
    }
  }

  function onSelectTariff(tid: string) {
    setTariffId(tid);
    const t = (snapshot.tariffs ?? []).find((x) => x.id === tid);
    if (t) {
      setMarkupStr(String(t.markupBp / 100));
      setMarkupBase(t.base);
      setMarkupPeriod(t.period);
    }
  }

  const preview = useMemo(() => {
    const price = parseRub(priceStr);
    const down = parseRub(downStr);
    const months = Number(monthsStr);
    const bp = parsePercentBp(markupStr);
    if (!price || price <= 0 || !months || months < 1 || down >= price) return null;
    return calcContract({
      price,
      downPayment: Math.max(0, down),
      termMonths: months,
      markupBp: Math.max(0, bp),
      period: markupPeriod,
      base: markupBase,
      roundTo,
    });
  }, [priceStr, downStr, monthsStr, markupStr, markupBase, markupPeriod, roundTo]);

  const counts = useMemo(
    () => ({
      ACTIVE: snapshot.contracts.filter((c) => c.status === "ACTIVE").length,
      OVERDUE: snapshot.contracts.filter((c) => c.status === "ACTIVE" && c.isOverdue).length,
      CLOSED: snapshot.contracts.filter((c) => c.status === "CLOSED").length,
    }),
    [snapshot.contracts],
  );

  const filtered = useMemo(() => {
    return snapshot.contracts
      .filter((c) => {
        if (!matchQuery(q, [`${prefix}${c.number}`, String(c.number), c.clientName, c.productName, c.clientPhone])) {
          return false;
        }
        if (listTab === "ACTIVE" && c.status !== "ACTIVE") return false;
        if (listTab === "OVERDUE" && !(c.status === "ACTIVE" && c.isOverdue)) return false;
        if (listTab === "CLOSED" && c.status !== "CLOSED") return false;
        if (onlyOverdueFilter && !c.isOverdue) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === "debt") return b.remainingAmount - a.remainingAmount;
        if (sort === "name") return a.clientName.localeCompare(b.clientName, "ru");
        if (sort === "num") return b.number - a.number;
        return (b.startDate ?? "").localeCompare(a.startDate ?? "") || b.number - a.number;
      });
  }, [snapshot.contracts, q, prefix, listTab, onlyOverdueFilter, sort]);

  const sumTotal = useMemo(() => filtered.reduce((s, c) => s + c.totalAmount, 0), [filtered]);
  const sumRemaining = useMemo(
    () => filtered.reduce((s, c) => s + (c.status === "ACTIVE" ? c.remainingAmount : 0), 0),
    [filtered],
  );

  const detail = useMemo(
    () => snapshot.contracts.find((c) => c.id === selectedId) ?? null,
    [snapshot.contracts, selectedId],
  );

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const price = parseRub(priceStr);
      const downPayment = parseRub(downStr);
      const purchasePrice = canFinance && purchasePriceStr.trim() ? parseRub(purchasePriceStr) : 0;
      const migratedPaid = migratedPaidStr.trim() ? parseRub(migratedPaidStr) : 0;
      const months = Number(monthsStr);
      const markupBp = parsePercentBp(markupStr);
      const client = snapshot.clients.find((c) => c.id === clientId);
      const box = snapshot.cashboxes.find((b) => b.id === cashboxId);

      const op = createOfflineContractCreateOp({
        clientId,
        clientName: client?.fullName,
        productId: productId || undefined,
        productName,
        productDetails: productDetails || undefined,
        price,
        purchasePrice,
        downPayment,
        markupBp,
        months,
        markupBase,
        markupPeriod,
        tariffId: tariffId || undefined,
        startDate,
        firstDueDate,
        cashboxId: downPayment > 0 ? cashboxId : undefined,
        cashboxName: box?.name,
        managerId: managerId || undefined,
        investorId: isOwner ? investorId || undefined : undefined,
        supplierId: canFinance ? supplierId || undefined : undefined,
        purchaseFromCash: canFinance ? purchaseFromCash : false,
        purchaseCashboxId: canFinance && purchaseFromCash ? purchaseCashboxId : undefined,
        migratedPaid,
        note: note || undefined,
      });
      const ok = await enqueueOp(op, `Договор «${productName.trim()}» оформлен`);
      if (ok) {
        setShowForm(false);
        setProductId("");
        setProductName("");
        setProductDetails("");
        setPriceStr("");
        setPurchasePriceStr("");
        setDownStr("0");
        setNote("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка оформления договора");
    }
  }

  // ==================== CONTRACT DETAIL VIEW (/contracts/[id]) ====================
  if (detail) {
    const num = prefix + detail.number;
    const paidPct =
      detail.totalAmount > 0
        ? Math.min(100, Math.round((detail.paidAmount * 100) / detail.totalAmount))
        : 0;
    const schedule = detail.schedule ?? [];
    const paidInstallments = schedule.filter((s) => s.paidAmount >= s.amount).length;
    const overdueInstallments = schedule.filter((s) => s.dueDate < today && s.paidAmount < s.amount).length;
    const detailPayments = (snapshot.recentPayments ?? []).filter((p) => p.contractId === detail.id);
    const detailContacts = (snapshot.contacts ?? []).filter((c) => c.contractId === detail.id);
    const nextDelta = detail.nextDueDate ? daysDeltaLabel(detail.nextDueDate, today) : null;
    const lastEdited = lastEditedLabelFor(snapshot, "Contract", detail.id);
    const phoneDigits = detail.clientPhone.replace(/\D/g, "");
    const statusLabel =
      detail.status === "ACTIVE" && detail.isOverdue
        ? `Просрочка ${detail.daysOverdue} дн.`
        : detail.status === "ACTIVE"
          ? "Действует"
          : "Закрыт";
    const statusTone =
      detail.status === "ACTIVE" && detail.isOverdue ? "red" : detail.status === "ACTIVE" ? "green" : "blue";

    const detailMenuItems: SheetItem[] = [
      { label: "Карточка клиента", icon: "👤", onClick: () => openClientDetail(detail.clientId) },
      { label: "Печать договора PDF", icon: "🖨", onClick: () => printContract(detail) },
      { label: "Позвонить клиенту", href: "tel:+" + phoneDigits, external: true, icon: "✆", hint: formatPhoneRu(detail.clientPhone) },
      { label: "Написать в WhatsApp", href: "https://wa.me/" + phoneDigits, external: true, icon: "💬" },
    ];

    const tabs: { id: DetailTab; label: string; count?: number; icon: React.ReactNode }[] = [
      {
        id: "overview",
        label: "Обзор",
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="9" />
            <path d="M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2.5 5 2 5 4.5a2.5 2.5 0 0 1-5 0M12 6v12" />
          </svg>
        ),
      },
      {
        id: "schedule",
        label: "График",
        count: schedule.length,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <path d="M16 2v4M8 2v4M3 10h18" />
          </svg>
        ),
      },
      {
        id: "payments",
        label: "Платежи",
        count: detailPayments.length,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
          </svg>
        ),
      },
      {
        id: "work",
        label: "Работа",
        count: detailContacts.length > 0 ? detailContacts.length : undefined,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92Z" />
          </svg>
        ),
      },
    ];

    return (
      <div className="space-y-4">
        {/* Compact banking header matching ContractDetailView.tsx */}
        <div className="flex items-start gap-2 sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            aria-label="К списку договоров"
            className="-ml-1.5 flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#e6f3ec] hover:text-[#148f47] dark:text-emerald-200/70 dark:hover:bg-emerald-950/60"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </button>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-xl">
                {num}
              </h1>
              <Badge tone={statusTone}>{statusLabel}</Badge>
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-emerald-100/60 sm:text-sm">
              {detail.clientName} · {detail.productName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => printContract(detail)}
              className="btn-sec btn-sm rounded-full px-3"
            >
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
              </svg>
              <span>PDF</span>
            </button>
            {snapshot.canTakePayments && detail.status === "ACTIVE" && (
              <button
                type="button"
                onClick={() => startPaymentFor(detail.id, detail.nextDueAmount || detail.remainingAmount)}
                aria-label="Принять оплату"
                className="flex size-10 items-center justify-center rounded-full bg-[#19b965] text-white shadow-sm transition hover:bg-[#149a53] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </button>
            )}
            <RowMenu
              label={"Действия: " + num}
              title={num + " · " + detail.clientName}
              subtitle={detail.productName}
              items={detailMenuItems}
            />
          </div>
        </div>

        {/* Horizontal underline tabs */}
        <div className="-mx-4 overflow-x-auto border-b border-[#0f2d1e]/[0.08] px-4 sm:mx-0 sm:px-0 dark:border-emerald-400/12">
          <div className="flex min-w-max gap-1">
            {tabs.map((t) => {
              const active = detailTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={
                    "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition " +
                    (active
                      ? "border-[#19b965] text-[#0d2118] dark:text-white"
                      : "border-transparent text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/60 dark:hover:text-white")
                  }
                >
                  <span className={active ? "text-[#148f47] dark:text-emerald-400" : "opacity-75"}>{t.icon}</span>
                  <span>{t.label}</span>
                  {t.count != null && (
                    <span className="rounded-full bg-[#edf4f0] px-1.5 py-0.5 text-[11px] font-semibold text-[#567164] dark:bg-emerald-950/80 dark:text-emerald-200/75">
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB: OVERVIEW */}
        {detailTab === "overview" && (
          <div className="space-y-3.5">
            <section className="card overflow-hidden !p-0">
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="muted text-xs font-medium">Остаток долга</span>
                  <span className="rounded-full bg-[#e6f3ec] px-2.5 py-0.5 text-xs font-semibold text-[#148f47] dark:bg-emerald-950/80 dark:text-emerald-300">
                    {paidPct}% оплачено
                  </span>
                </div>
                <Money v={detail.remainingAmount} className="mt-1 block text-3xl font-bold tracking-tight" />
                <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#19b965] to-[#16a34a] transition-all"
                    style={{ width: paidPct + "%" }}
                  />
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="muted">
                    оплачено <Money v={detail.paidAmount} className="font-semibold text-slate-700 dark:text-slate-200" /> из{" "}
                    <Money v={detail.totalAmount} />
                  </span>
                  {detail.overdueAmount > 0 && (
                    <Badge tone="red">
                      просрочено <Money v={detail.overdueAmount} /> · {detail.daysOverdue} дн.
                    </Badge>
                  )}
                </div>
                {lastEdited && (
                  <p className="mt-2 text-[11px] text-[#567164] dark:text-emerald-200/55">{lastEdited}</p>
                )}
              </div>
              <div className="grid grid-cols-2 divide-x divide-[#0f2d1e]/[0.07] border-t border-[#0f2d1e]/[0.07] dark:divide-emerald-400/15 dark:border-emerald-400/15">
                <div className="p-4">
                  <div className="muted text-xs">Следующий платёж</div>
                  {detail.nextDueDate && detail.nextDueAmount > 0 ? (
                    <>
                      <Money v={detail.nextDueAmount} className="mt-1 block text-lg font-bold tracking-tight sm:text-xl" />
                      <p
                        className={
                          "mt-0.5 truncate text-xs " +
                          (nextDelta?.overdue ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                        }
                      >
                        {formatIsoDateRu(detail.nextDueDate)} · {nextDelta?.text}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                      <p className="muted mt-0.5 text-xs">график закрыт</p>
                    </>
                  )}
                </div>
                <div className="p-4">
                  <div className="muted text-xs">Взносы</div>
                  <div className="mt-1 text-lg font-bold tracking-tight sm:text-xl">
                    {paidInstallments} из {schedule.length}
                  </div>
                  <p
                    className={
                      "mt-0.5 truncate text-xs " +
                      (overdueInstallments > 0 ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                    }
                  >
                    {overdueInstallments > 0 ? "просрочено " + overdueInstallments : "без штрафов"}
                  </p>
                </div>
              </div>
            </section>

            {/* 1-tap Pay CTA */}
            {snapshot.canTakePayments && detail.status === "ACTIVE" && (
              <section className="card space-y-3">
                <div>
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    {detail.overdueAmount > 0 ? "Есть просрочка к оплате" : "Быстрый приём оплаты"}
                  </div>
                  <p className="muted text-xs">
                    Рекомендуемая сумма:{" "}
                    <span className="font-semibold text-[#0d2118] dark:text-white">
                      {formatRub(detail.overdueAmount > 0 ? detail.overdueAmount : detail.nextDueAmount || detail.remainingAmount)}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      startPaymentFor(
                        detail.id,
                        detail.overdueAmount > 0 ? detail.overdueAmount : detail.nextDueAmount || detail.remainingAmount,
                      )
                    }
                    className="btn flex-1 rounded-full py-2.5"
                  >
                    Принять оплату
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab("schedule")}
                    className="btn-sec rounded-full px-4 py-2.5"
                  >
                    График
                  </button>
                </div>
              </section>
            )}

            {/* Participants & product card */}
            <section className="card overflow-hidden !p-0">
              <div className="px-4 py-3">
                <h2 className="text-sm font-semibold text-[#0d2118] dark:text-white">Участники и товар</h2>
              </div>
              <button
                type="button"
                onClick={() => openClientDetail(detail.clientId)}
                className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3 text-left transition hover:bg-[#f4fbf7] dark:border-emerald-400/10 dark:hover:bg-emerald-950/30"
              >
                <Avatar name={detail.clientName} />
                <div className="min-w-0 flex-1">
                  <div className="muted text-[11px]">Клиент</div>
                  <div className="truncate text-sm font-semibold text-[#0d2118] dark:text-white">
                    {detail.clientName}
                  </div>
                  <div className="muted text-xs">{formatPhoneRu(detail.clientPhone)}</div>
                </div>
                <svg viewBox="0 0 24 24" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </button>
              <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-3 dark:border-emerald-400/10">
                <div className="muted text-[11px]">Товар</div>
                <div className="text-sm font-semibold text-[#0d2118] dark:text-white">{detail.productName}</div>
                <div className="muted mt-0.5 text-xs">
                  от {formatIsoDateRu(detail.startDate)} · {detail.months ?? schedule.length} мес. · итого{" "}
                  {formatRub(detail.totalAmount)}
                </div>
                {detail.productDetails && (
                  <div className="muted mt-1 text-xs">{detail.productDetails}</div>
                )}
              </div>
            </section>
          </div>
        )}

        {/* TAB: SCHEDULE */}
        {detailTab === "schedule" && (
          <ListCard>
            {schedule.length === 0 ? (
              <ListEmpty>График платежей отсутствует</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {schedule.map((row, idx) => {
                  const done = row.paidAmount >= row.amount;
                  const late = !done && row.dueDate < today;
                  return (
                    <div key={idx} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div>
                        <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                          #{idx + 1} · {formatIsoDateRu(row.dueDate)}
                        </div>
                        <div className="muted text-xs">
                          оплачено {formatRub(row.paidAmount)} из {formatRub(row.amount)}
                        </div>
                      </div>
                      <div className="text-right">
                        <Money v={row.amount} className="text-sm font-bold" />
                        <div className="mt-0.5">
                          {done ? (
                            <Badge tone="green">Оплачен</Badge>
                          ) : late ? (
                            <Badge tone="red">Просрочка</Badge>
                          ) : (
                            <Badge tone="slate">Ожидается</Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </ListCard>
        )}

        {/* TAB: PAYMENTS */}
        {detailTab === "payments" && (
          <ListCard>
            {detailPayments.length === 0 ? (
              <ListEmpty>Платежей по этому договору пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {detailPayments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div>
                      <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                        {formatIsoDateRu(p.date)}
                      </div>
                      <div className="muted text-xs">{p.cashboxName ?? "Касса"}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold text-[#148f47] dark:text-emerald-400">
                        +{formatRub(p.amount)}
                      </div>
                      <div className="muted text-[11px]">
                        {p.kind === "DOWN_PAYMENT" ? "первый взнос" : p.kind === "EARLY_PAYOFF" ? "досрочное" : "платёж"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ListCard>
        )}

        {/* TAB: WORK */}
        {detailTab === "work" && (
          <ListCard>
            {detailContacts.length === 0 ? (
              <ListEmpty>Контактов по договору пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {detailContacts.map((cnt) => (
                  <div key={cnt.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0d2118] dark:text-white">
                        {CONTACT_TYPE_LABELS[cnt.type] ?? cnt.type}
                      </span>
                      <span className="muted text-xs">{formatIsoDateRu(cnt.createdAt)}</span>
                    </div>
                    {cnt.text && <p className="mt-1 text-xs text-slate-600 dark:text-emerald-100/75">{cnt.text}</p>}
                    {cnt.promiseDate && (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                        Обещал {formatIsoDateRu(cnt.promiseDate)}
                        {cnt.promiseAmount ? ` · ${formatRub(cnt.promiseAmount)}` : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ListCard>
        )}
      </div>
    );
  }

  // ==================== CONTRACTS LIST VIEW (/contracts) ====================
  return (
    <div className="space-y-4">
      <PageHeader
        title="Договоры"
        subtitle={`${snapshot.contracts.length} в списке`}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowForm((v) => !v)}
              className="btn rounded-full px-4"
            >
              {showForm ? "Скрыть" : "+ Договор"}
            </button>
          ) : undefined
        }
      />

      {showForm && (
        <form onSubmit={onSubmit} className="card space-y-3">
          <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Новый договор мурабахи</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">Клиент *</span>
              <select value={clientId} onChange={(e) => setClientId(e.target.value)} className="input" required>
                <option value="">Выберите клиента</option>
                {snapshot.clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.fullName} ({formatPhoneRu(c.phone)})
                  </option>
                ))}
              </select>
            </label>
            {(snapshot.products ?? []).length > 0 && (
              <label className="block">
                <span className="label">Товар со склада</span>
                <select value={productId} onChange={(e) => onSelectProduct(e.target.value)} className="input">
                  <option value="">Ввести вручную</option>
                  {(snapshot.products ?? []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} — {formatRub(p.price)}
                      {p.stock != null ? ` (ост. ${p.stock})` : ""}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block">
              <span className="label">Наименование товара *</span>
              <input value={productName} onChange={(e) => setProductName(e.target.value)} className="input" placeholder="iPhone 15 Pro Max" required />
            </label>
            <label className="block">
              <span className="label">Описание / IMEI / серийный номер</span>
              <input value={productDetails} onChange={(e) => setProductDetails(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Цена продажи, ₽ *</span>
              <input inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} className="input" required />
            </label>
            {canFinance && (
              <label className="block">
                <span className="label">Закупочная цена, ₽</span>
                <input inputMode="decimal" value={purchasePriceStr} onChange={(e) => setPurchasePriceStr(e.target.value)} className="input" />
              </label>
            )}
            <label className="block">
              <span className="label">Первый взнос, ₽</span>
              <input inputMode="decimal" value={downStr} onChange={(e) => setDownStr(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Срок, мес. *</span>
              <input type="number" min={1} max={120} value={monthsStr} onChange={(e) => setMonthsStr(e.target.value)} className="input" required />
            </label>
            {(snapshot.tariffs ?? []).length > 0 && (
              <label className="block">
                <span className="label">Тариф</span>
                <select value={tariffId} onChange={(e) => onSelectTariff(e.target.value)} className="input">
                  <option value="">Вручную</option>
                  {(snapshot.tariffs ?? []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.markupBp / 100}%)
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block">
              <span className="label">Наценка, %</span>
              <input inputMode="decimal" value={markupStr} onChange={(e) => setMarkupStr(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">База наценки</span>
              <select value={markupBase} onChange={(e) => setMarkupBase(e.target.value as MarkupBaseT)} className="input">
                <option value="REMAINDER">На остаток (цена − взнос)</option>
                <option value="PRICE">На полную цену</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Период наценки</span>
              <select value={markupPeriod} onChange={(e) => setMarkupPeriod(e.target.value as MarkupPeriodT)} className="input">
                <option value="TERM">За весь срок</option>
                <option value="MONTH">В месяц</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Дата договора</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setFirstDueDate(addOneMonthIso(e.target.value));
                }}
                className="input"
              />
            </label>
            <label className="block">
              <span className="label">Дата первого платежа</span>
              <input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} className="input" />
            </label>
            {snapshot.cashboxes.length > 0 && (
              <label className="block">
                <span className="label">Касса (первый взнос)</span>
                <select value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input">
                  {snapshot.cashboxes.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({formatRub(b.balance)})
                    </option>
                  ))}
                </select>
              </label>
            )}
            {(snapshot.staff ?? []).length > 0 && (
              <label className="block">
                <span className="label">Менеджер</span>
                <select value={managerId} onChange={(e) => setManagerId(e.target.value)} className="input">
                  <option value="">По умолчанию</option>
                  {(snapshot.staff ?? []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {isOwner && (snapshot.investors ?? []).length > 0 && (
              <label className="block">
                <span className="label">Инвестор</span>
                <select value={investorId} onChange={(e) => setInvestorId(e.target.value)} className="input">
                  <option value="">Собственные средства</option>
                  {(snapshot.investors ?? []).map((inv) => (
                    <option key={inv.id} value={inv.id}>
                      {inv.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canFinance && (snapshot.suppliers ?? []).length > 0 && (
              <label className="block">
                <span className="label">Поставщик</span>
                <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="input">
                  <option value="">Без поставщика</option>
                  {(snapshot.suppliers ?? []).map((sup) => (
                    <option key={sup.id} value={sup.id}>
                      {sup.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {canFinance && (
              <div className="sm:col-span-2 flex flex-wrap items-center gap-3 rounded-2xl bg-[#f4fbf7] p-3 dark:bg-emerald-950/35">
                <label className="flex items-center gap-2 text-xs font-medium">
                  <input
                    type="checkbox"
                    checked={purchaseFromCash}
                    onChange={(e) => setPurchaseFromCash(e.target.checked)}
                  />
                  Списать закупку из кассы
                </label>
                {purchaseFromCash && (
                  <select value={purchaseCashboxId} onChange={(e) => setPurchaseCashboxId(e.target.value)} className="input w-auto text-xs">
                    {snapshot.cashboxes.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
            <label className="block">
              <span className="label">Уже оплачено (перенос из тетради), ₽</span>
              <input inputMode="decimal" value={migratedPaidStr} onChange={(e) => setMigratedPaidStr(e.target.value)} className="input" placeholder="0" />
            </label>
            <label className="block sm:col-span-2">
              <span className="label">Примечание</span>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="input" />
            </label>
          </div>

          {preview && (
            <div className="grid grid-cols-2 gap-2 rounded-2xl bg-[#ecfdf3] p-3 text-xs sm:grid-cols-4 dark:bg-emerald-950/45">
              <div>
                <div className="muted">Итого</div>
                <div className="font-bold">{formatRub(preview.total)}</div>
              </div>
              <div>
                <div className="muted">Наценка</div>
                <div className="font-bold text-[#148f47] dark:text-emerald-300">{formatRub(preview.markup)}</div>
              </div>
              <div>
                <div className="muted">К доплате</div>
                <div className="font-bold">{formatRub(preview.financed)}</div>
              </div>
              <div>
                <div className="muted">В месяц</div>
                <div className="font-bold">{formatRub(preview.monthly)}</div>
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="btn-sec rounded-full px-4">
              Отмена
            </button>
            <button type="submit" className="btn rounded-full px-5">
              Оформить договор
            </button>
          </div>
        </form>
      )}

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="№ договора, клиент, товар" />
          <FilterButton
            active={onlyOverdueFilter}
            onClick={() => setOnlyOverdueFilter((v) => !v)}
            label="Только с просрочкой"
          />
          <SortButton
            value={sort}
            onChange={setSort}
            options={[
              { value: "new", label: "Сначала новые" },
              { value: "debt", label: "По остатку долга" },
              { value: "num", label: "По номеру" },
              { value: "name", label: "По клиенту" },
            ]}
          />
        </div>

        <PillRow>
          <Pill active={listTab === "ACTIVE"} onClick={() => setListTab("ACTIVE")} count={counts.ACTIVE}>
            Действующие
          </Pill>
          <Pill active={listTab === "OVERDUE"} onClick={() => setListTab("OVERDUE")} count={counts.OVERDUE}>
            С просрочкой
          </Pill>
          <Pill active={listTab === "CLOSED"} onClick={() => setListTab("CLOSED")} count={counts.CLOSED}>
            Закрытые
          </Pill>
        </PillRow>

        <ListCard>
          {filtered.length === 0 ? (
            <ListEmpty>Договоров не найдено</ListEmpty>
          ) : (
            <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {filtered.map((c) => {
                const late = c.status === "ACTIVE" && c.isOverdue;
                const pct =
                  c.totalAmount > 0 ? Math.min(100, Math.round((c.paidAmount * 100) / c.totalAmount)) : 0;
                const num = prefix + c.number;
                const items: SheetItem[] = [
                  { label: "Открыть договор", icon: "📄", onClick: () => { setSelectedId(c.id); setDetailTab("overview"); } },
                  ...(snapshot.canTakePayments && c.status === "ACTIVE"
                    ? [{ label: "Принять оплату", icon: "₽", onClick: () => startPaymentFor(c.id, c.nextDueAmount || c.remainingAmount) }]
                    : []),
                  { label: "Карточка клиента", icon: "👤", onClick: () => openClientDetail(c.clientId) },
                  { label: "Печать PDF", icon: "🖨", onClick: () => printContract(c) },
                ];
                return (
                  <div key={c.id} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => { setSelectedId(c.id); setDetailTab("overview"); }}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                    >
                      <Avatar name={c.clientName} tone={late ? "red" : "default"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">
                          {c.clientName}
                        </span>
                        <span className="muted mt-0.5 block truncate text-sm">
                          <span className="font-medium text-[#148f47] dark:text-emerald-400">{num}</span> · {c.productName}
                          {c.nextDueDate && c.status === "ACTIVE" ? ` · след. ${formatIsoDateRu(c.nextDueDate)}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span
                          className={
                            "block text-[15px] font-semibold tabular-nums " +
                            (late ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-white")
                          }
                        >
                          {rub(c.status === "ACTIVE" ? c.remainingAmount : c.totalAmount)}
                        </span>
                        <span className="mt-0.5 flex items-center justify-end gap-1.5 text-xs">
                          {late ? (
                            <span className="text-rose-500 dark:text-rose-400">просрочка {c.daysOverdue} дн.</span>
                          ) : c.status === "ACTIVE" ? (
                            <>
                              <span className="h-1 w-10 overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
                                <span className="block h-full rounded-full bg-[#21a038]" style={{ width: pct + "%" }} />
                              </span>
                              <span className="muted">{pct}%</span>
                            </>
                          ) : (
                            <span className="muted">закрыт</span>
                          )}
                        </span>
                      </span>
                    </button>
                    <RowMenu
                      label={"Действия: " + num}
                      title={num + " · " + c.clientName}
                      subtitle={c.productName}
                      items={items}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <ListFooter
            left={
              <>
                Всего: {filtered.length} · сумма договоров {rub(sumTotal)}
              </>
            }
            right={<>Остаток: {rub(sumRemaining)}</>}
          />
        </ListCard>
      </div>
    </div>
  );
}
