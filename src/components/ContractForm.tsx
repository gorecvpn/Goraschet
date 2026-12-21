"use client";

import { useEffect, useMemo, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  calcContract,
  generateSchedule,
  pickTariff,
  parseRub,
  formatRub,
  formatBp,
  type MarkupPeriodT,
  type MarkupBaseT,
} from "@/lib/money";
import { parseDate, formatDate, addMonths, addDays, toISODate } from "@/lib/dates";
import { ClientPicker, filterClientsForPicker } from "./ClientPicker";
import { UnsavedChangesModal } from "./UnsavedChangesModal";
import { formatPhone } from "@/lib/normalize";
import {
  computeContractItemsSummary,
  computeContractMissingFields,
  computeDownPaymentFromPercent,
  computeManualTotalMarkupOverride,
  formatPhoneMaskRu,
  isFormDirty,
  toFullRuPhone,
  type ContractItemRow,
} from "@/lib/formHelpers";

type Opt = { id: string; name: string };
export type TariffOpt = {
  id: string;
  name: string;
  minMonths: number;
  maxMonths: number;
  minDownBp: number;
  isDefault: boolean;
  active: boolean;
  markupBp: number;
  period: MarkupPeriodT;
  base: MarkupBaseT;
  allowOverride: boolean;
};
type ProductOpt = { id: string; name: string; price: number; purchasePrice: number };

export interface ContractFormProps {
  action?: (fd: FormData) => Promise<{ ok: true; redirect: string } | { ok: false; error: string }>;
  onOfflineSubmit?: (fd: FormData) => Promise<{ ok: true; contractId: string } | { ok: false; error: string }>;
  offlineMode?: boolean;
  onOfflineDone?: (contractId: string) => void;
  onCancel?: () => void;
  clients: (Opt & { phone: string })[];
  clientId?: string;
  tariffs: TariffOpt[];
  cashboxes: Opt[];
  investors: Opt[];
  suppliers?: Opt[];
  stages?: Opt[];
  investorMode?: string;
  managers: Opt[];
  products: ProductOpt[];
  finance: boolean;
  roundTo: number;
  today: string;
  blacklistWarning: boolean;
  prefill?: {
    productName?: string;
    price?: number;
    downPayment?: number;
    termMonths?: number;
    markupBp?: number;
    applicationId?: string;
    items?: string;
    purchasePrice?: number;
    guarantors?: { fullName: string; phone: string; relation?: string | null }[];
  };
}

const rub = (k: number) => (k ? (k / 100).toString() : "");
const MARKUP_PILLS = [10, 15, 20, 25, 30];
const TERM_PILLS = [6, 12, 24, 36];
const DOWN_PILLS = [10, 20, 30, 50];
const ROUND_OPTIONS: [number, string][] = [
  [1, "без округления"],
  [1000, "до 10 ₽"],
  [5000, "до 50 ₽"],
  [10000, "до 100 ₽"],
  [50000, "до 500 ₽"],
];

function buildInitialItems(pre: NonNullable<ContractFormProps["prefill"]>): ContractItemRow[] {
  if (pre.items) {
    try {
      const parsed = JSON.parse(pre.items) as { name?: string; quantity?: number; price?: number }[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed.map((it, idx) => ({
          id: "item-" + (idx + 1),
          name: it.name ?? "",
          quantity: it.quantity && it.quantity >= 1 ? Math.floor(it.quantity) : 1,
          price: it.price ? rub(it.price) : "",
        }));
      }
    } catch {
      // fallback below
    }
  }
  return [
    {
      id: "item-1",
      name: pre.productName ?? "",
      quantity: 1,
      price: pre.price ? rub(pre.price) : "",
      purchasePrice: pre.purchasePrice ? rub(pre.purchasePrice) : "",
    },
  ];
}

export function ContractForm(p: ContractFormProps) {
  const pre = p.prefill ?? {};
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  // Participants
  const [clientSel, setClientSel] = useState(p.clientId ?? "");
  useEffect(() => {
    if (p.clientId) setClientSel(p.clientId);
  }, [p.clientId]);

  const initGuarantor = pre.guarantors?.[0];
  const [guarantorQuery, setGuarantorQuery] = useState("");
  const [guarantorOpen, setGuarantorOpen] = useState(false);
  const [guarantorName, setGuarantorName] = useState(initGuarantor?.fullName ?? "");
  const [guarantorPhone, setGuarantorPhone] = useState(
    initGuarantor?.phone ? formatPhoneMaskRu(initGuarantor.phone) : "",
  );
  const [guarantorRelation, setGuarantorRelation] = useState(initGuarantor?.relation ?? "");
  const [customGuarantorMode, setCustomGuarantorMode] = useState(Boolean(initGuarantor?.fullName));
  const guarantorWrapRef = useRef<HTMLDivElement | null>(null);

  // Items & Supplier
  const [supplierId, setSupplierId] = useState("");
  const [items, setItems] = useState<ContractItemRow[]>(() => buildInitialItems(pre));
  const [openCatalogIdx, setOpenCatalogIdx] = useState<number | null>(null);
  const nextItemIdRef = useRef(items.length + 1);
  const [manualTotalOn, setManualTotalOn] = useState(false);
  const [manualTotalStr, setManualTotalStr] = useState("");

  // Terms
  const [tariffSel, setTariffSel] = useState<string>(p.tariffs.some((t) => t.active) ? "auto" : "none");
  const [markupMode, setMarkupMode] = useState<"%" | "₽">("%");
  const [percent, setPercent] = useState(
    pre.markupBp != null ? String(pre.markupBp / 100) : "15",
  );
  const [manualMarkupRub, setManualMarkupRub] = useState("");
  const [base, setBase] = useState<MarkupBaseT>("REMAINDER");

  const [termMode, setTermMode] = useState<"auto" | "flexible">("auto");
  const [term, setTerm] = useState(pre.termMonths ?? 12);
  const [showOffsetDays, setShowOffsetDays] = useState(false);
  const [offsetDays, setOffsetDays] = useState(0);
  const [intervalDaysStr, setIntervalDaysStr] = useState("");

  const [downMode, setDownMode] = useState<"₽" | "%">("₽");
  const [downRub, setDownRub] = useState(rub(pre.downPayment ?? 0));
  const [downPercent, setDownPercent] = useState("");

  const [start, setStart] = useState(p.today);
  const [customFirst, setCustomFirst] = useState(toISODate(addMonths(parseDate(p.today), 1)));
  const [roundTo, setRoundTo] = useState(p.roundTo || 10000);
  const [mode, setMode] = useState<"LAST" | "EQUAL">("LAST");
  const [showSchedule, setShowSchedule] = useState(false);
  const [showExtra, setShowExtra] = useState(false);
  const [notes, setNotes] = useState("");
  const [cashboxId, setCashboxId] = useState(p.cashboxes[0]?.id ?? "");

  // Close guarantor dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (guarantorWrapRef.current && !guarantorWrapRef.current.contains(e.target as Node)) {
        setGuarantorOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // Auto-compute firstDueDate in auto mode from start + 1 month + offsetDays
  const firstDueDate = useMemo(() => {
    if (termMode === "flexible") return customFirst;
    const baseDate = addMonths(parseDate(start), 1);
    return toISODate(offsetDays !== 0 ? addDays(baseDate, offsetDays) : baseDate);
  }, [termMode, customFirst, start, offsetDays]);

  const itemsSummary = useMemo(() => computeContractItemsSummary(items), [items]);
  const priceK = itemsSummary.totalPriceK;

  // Down payment in kopecks
  const downK = useMemo(() => {
    if (downMode === "%") {
      const pct = parseFloat(downPercent.replace(",", ".")) || 0;
      return computeDownPaymentFromPercent(priceK, pct);
    }
    return safe(() => parseRub(downRub), 0);
  }, [downMode, downPercent, downRub, priceK]);

  const tariff = useMemo(() => {
    if (tariffSel === "none") return null;
    if (tariffSel === "auto") return pickTariff(p.tariffs, term, priceK, downK);
    return p.tariffs.find((t) => t.id === tariffSel) ?? null;
  }, [tariffSel, term, priceK, downK, p.tariffs]);

  const locked = !!tariff && !tariff.allowOverride;
  const effPercent =
    tariff && (locked || percent === "")
      ? tariff.markupBp / 100
      : parseFloat((percent || "0").replace(",", ".")) || 0;
  const effPeriod: MarkupPeriodT = "TERM";
  const effBase = tariff && (locked || percent === "") ? tariff.base : base;

  const effManualK = useMemo(() => {
    if (locked) return null;
    if (manualTotalOn && manualTotalStr.trim() !== "") {
      const manualTotalK = safe(() => parseRub(manualTotalStr), 0);
      return computeManualTotalMarkupOverride({ manualTotalK, priceK });
    }
    if (markupMode === "₽" && manualMarkupRub.trim() !== "") {
      return safe(() => parseRub(manualMarkupRub), null);
    }
    return null;
  }, [locked, manualTotalOn, manualTotalStr, priceK, markupMode, manualMarkupRub]);

  const effIntervalDays = useMemo(() => {
    if (termMode !== "flexible") return null;
    const n = parseInt(intervalDaysStr, 10);
    return Number.isInteger(n) && n >= 1 && n <= 365 ? n : null;
  }, [termMode, intervalDaysStr]);

  const missingFields = useMemo(
    () =>
      computeContractMissingFields({
        clientId: clientSel,
        hasItemName: itemsSummary.hasItemName,
        totalPriceK: priceK,
        termMonths: term,
      }),
    [clientSel, itemsSummary.hasItemName, priceK, term],
  );

  const result = useMemo(() => {
    if (priceK <= 0 || term < 1) {
      return { calc: null, sched: [], error: null as string | null };
    }
    try {
      const calc = calcContract({
        price: priceK,
        downPayment: downK,
        termMonths: term,
        markupBp: Math.round(effPercent * 100),
        period: effPeriod,
        base: effBase,
        markupOverride: effManualK,
        roundTo,
        mode,
        intervalDays: effIntervalDays,
      });
      const sched = generateSchedule(
        calc.financed,
        term,
        parseDate(firstDueDate),
        roundTo,
        effIntervalDays,
      ).map((s, i) => ({ ...s, amount: calc.amounts[i] }));
      return { calc, sched, error: null as string | null };
    } catch (e) {
      return { calc: null, sched: [], error: (e as Error).message };
    }
  }, [priceK, downK, term, effPercent, effPeriod, effBase, effManualK, roundTo, mode, firstDueDate, effIntervalDays]);

  const guarantorMatches = useMemo(() => {
    const filtered = filterClientsForPicker(p.clients, guarantorQuery).filter((c) => c.id !== clientSel);
    return filtered.slice(0, 8);
  }, [p.clients, guarantorQuery, clientSel]);

  // Dirty tracking for unsaved-changes confirmation modal
  const initialSnapshotRef = useRef<string>("");
  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        clientSel,
        guarantorName,
        guarantorPhone,
        supplierId,
        items,
        percent,
        manualMarkupRub,
        manualTotalStr,
        term,
        downRub,
        downPercent,
        notes,
      }),
    [
      clientSel,
      guarantorName,
      guarantorPhone,
      supplierId,
      items,
      percent,
      manualMarkupRub,
      manualTotalStr,
      term,
      downRub,
      downPercent,
      notes,
    ],
  );
  if (initialSnapshotRef.current === "") {
    initialSnapshotRef.current = currentSnapshot;
  }
  const dirty = isFormDirty(initialSnapshotRef.current, currentSnapshot);

  function addItemRow() {
    const id = "item-" + nextItemIdRef.current++;
    setItems((prev) => [...prev, { id, name: "", quantity: 1, price: "" }]);
  }

  function updateItemRow(idx: number, patch: Partial<ContractItemRow>) {
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function removeItemRow(idx: number) {
    setItems((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  }

  function handleCancelClick() {
    if (dirty) {
      setShowUnsavedModal(true);
      return;
    }
    if (p.onCancel) p.onCancel();
    else router.back();
  }

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setSubmitError(null);
    const fd = new FormData(e.currentTarget);
    if (!String(fd.get("clientId") ?? "").trim()) {
      setSubmitError("Выберите клиента");
      return;
    }
    if (!itemsSummary.hasItemName) {
      setSubmitError("Укажите название товара");
      return;
    }
    if (priceK <= 0) {
      setSubmitError("Укажите цену товара больше нуля");
      return;
    }
    if (p.onOfflineSubmit) {
      const offlineSubmit = p.onOfflineSubmit;
      startTransition(async () => {
        try {
          const res = await offlineSubmit(fd);
          if (!res.ok) {
            setSubmitError(res.error);
            return;
          }
          p.onOfflineDone?.(res.contractId);
        } catch (err) {
          setSubmitError(
            err instanceof Error && err.message
              ? "Не удалось оформить договор: " + err.message
              : "Не удалось оформить договор.",
          );
        }
      });
      return;
    }
    if (!p.action) {
      setSubmitError("Не удалось оформить договор.");
      return;
    }
    const action = p.action;
    startTransition(async () => {
      try {
        const res = await action(fd);
        if (!res.ok) {
          setSubmitError(res.error);
          return;
        }
        router.replace(res.redirect, { scroll: true });
      } catch (err) {
        setSubmitError(
          err instanceof Error && err.message
            ? "Не удалось оформить договор: " + err.message
            : "Не удалось оформить договор. Проверьте связь и попробуйте ещё раз.",
        );
      }
    });
  }

  const segWrapCls =
    "inline-flex rounded-xl bg-[#edf3ef] p-0.5 text-xs font-semibold dark:bg-emerald-950/70";
  const segBtnCls = (active: boolean) =>
    "rounded-lg px-2.5 py-1 transition " +
    (active
      ? "bg-white text-[#0d2118] shadow-sm dark:bg-[#19b965] dark:text-[#071810]"
      : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-200/65");
  const pillCls = (active: boolean) =>
    "rounded-full border px-3 py-1 text-xs font-semibold transition active:scale-95 " +
    (active
      ? "border-[#19b965] bg-[#e6f6ed] text-[#148f47] dark:border-emerald-400 dark:bg-emerald-950/80 dark:text-emerald-200"
      : "border-[#0f2d1e]/[0.1] bg-white text-[#3b5247] hover:bg-[#f4f8f5] dark:border-emerald-400/20 dark:bg-[#11261c] dark:text-emerald-100/75");

  const offsetLabel = offsetDays
    ? " (" + (offsetDays > 0 ? "+" : "") + String(offsetDays) + ")"
    : "";
  const paymentFreqLabel = effIntervalDays
    ? "Платёж каждые " + String(effIntervalDays) + " дн."
    : "Ежемесячный платёж";
  const paymentShortLabel = effIntervalDays
    ? "Платёж / " + String(effIntervalDays) + " дн."
    : "Ежемесячный платёж";

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4 pb-6">
        {/* Hidden canonical inputs for online Server Action & offline sync */}
        <input type="hidden" name="tariffId" value={tariff?.id ?? ""} />
        <input type="hidden" name="markupPercent" value={String(effPercent)} />
        <input type="hidden" name="markupManual" value={effManualK != null ? rub(effManualK) : ""} />
        <input type="hidden" name="period" value={effPeriod} />
        <input type="hidden" name="base" value={effBase} />
        <input type="hidden" name="productName" value={itemsSummary.combinedProductName} />
        <input type="hidden" name="price" value={rub(priceK)} />
        <input type="hidden" name="downPayment" value={rub(downK)} />
        <input type="hidden" name="termMonths" value={String(term)} />
        <input type="hidden" name="firstDueDate" value={firstDueDate} />
        <input type="hidden" name="roundTo" value={String(roundTo)} />
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="items" value={JSON.stringify(itemsSummary.serializedItems)} />
        {effIntervalDays != null && (
          <input type="hidden" name="intervalDays" value={String(effIntervalDays)} />
        )}
        {supplierId && <input type="hidden" name="supplierId" value={supplierId} />}
        {p.finance && itemsSummary.totalPurchaseK > 0 && (
          <input type="hidden" name="purchasePrice" value={rub(itemsSummary.totalPurchaseK)} />
        )}
        {guarantorName.trim() && guarantorPhone.trim() && (
          <>
            <input type="hidden" name="g1_name" value={guarantorName.trim()} />
            <input type="hidden" name="g1_phone" value={toFullRuPhone(guarantorPhone)} />
            {guarantorRelation.trim() && (
              <input type="hidden" name="g1_relation" value={guarantorRelation.trim()} />
            )}
          </>
        )}
        {pre.applicationId && <input type="hidden" name="applicationId" value={pre.applicationId} />}

        {/* 1. Участники */}
        <section className="card space-y-3.5">
          <h2 className="text-base font-semibold tracking-tight text-[#0d2118] dark:text-white">
            Участники
          </h2>

          <ClientPicker clients={p.clients} value={clientSel} onChange={setClientSel} />

          {/* Поручитель (необязательно) */}
          <div className="space-y-2" ref={guarantorWrapRef}>
            <div className="flex items-center justify-between gap-2">
              <span className="label !mb-0">Поручитель (необязательно)</span>
              {guarantorName && (
                <button
                  type="button"
                  onClick={() => {
                    setGuarantorName("");
                    setGuarantorPhone("");
                    setGuarantorRelation("");
                    setGuarantorQuery("");
                    setCustomGuarantorMode(false);
                  }}
                  className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-400"
                >
                  Убрать
                </button>
              )}
            </div>

            {guarantorName && !customGuarantorMode ? (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-[#edf7f1] px-3.5 py-2.5 dark:border-emerald-800/70 dark:bg-emerald-950/50">
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-[#0d2118] dark:text-white">
                    {guarantorName}
                  </div>
                  <div className="muted text-xs">{toFullRuPhone(guarantorPhone)}</div>
                </div>
                <button
                  type="button"
                  onClick={() => setCustomGuarantorMode(true)}
                  className="text-xs font-medium text-[#148f47] hover:underline dark:text-emerald-300"
                >
                  Изменить
                </button>
              </div>
            ) : (
              <div className="relative">
                <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                  <svg
                    viewBox="0 0 24 24"
                    className="mr-2 size-4 shrink-0 text-slate-400"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <input
                    type="text"
                    value={guarantorQuery}
                    onFocus={() => setGuarantorOpen(true)}
                    onChange={(e) => {
                      setGuarantorQuery(e.target.value);
                      setGuarantorOpen(true);
                    }}
                    placeholder="Поиск поручителя…"
                    className="w-full min-w-0 bg-transparent py-2.5 text-sm text-[#0d2118] outline-none placeholder:text-slate-400 dark:text-white"
                  />
                  {guarantorQuery && (
                    <button
                      type="button"
                      onClick={() => setGuarantorQuery("")}
                      className="ml-1 text-slate-400 hover:text-slate-600"
                    >
                      ×
                    </button>
                  )}
                </div>

                {guarantorOpen && (
                  <div className="absolute z-30 mt-1.5 w-full rounded-2xl border border-[#0f2d1e]/[0.1] bg-white p-1.5 shadow-[0_12px_32px_rgba(13,33,24,0.14)] dark:border-emerald-400/20 dark:bg-[#10241b]">
                    {guarantorMatches.length > 0 && (
                      <ul className="max-h-44 overflow-y-auto">
                        {guarantorMatches.map((c) => (
                          <li key={c.id}>
                            <button
                              type="button"
                              onClick={() => {
                                setGuarantorName(c.name);
                                setGuarantorPhone(formatPhoneMaskRu(c.phone));
                                setGuarantorQuery("");
                                setCustomGuarantorMode(false);
                                setGuarantorOpen(false);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-[#edf7f1] dark:hover:bg-emerald-950/70"
                            >
                              <span className="truncate font-medium text-[#0d2118] dark:text-white">
                                {c.name}
                              </span>
                              <span className="muted shrink-0 text-xs">{formatPhone(c.phone)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (guarantorQuery.trim()) setGuarantorName(guarantorQuery.trim());
                        setCustomGuarantorMode(true);
                        setGuarantorOpen(false);
                      }}
                      className="mt-1 flex w-full items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-[#148f47] hover:bg-[#edf7f1] dark:text-emerald-300 dark:hover:bg-emerald-950/70"
                    >
                      + Указать поручителя вручную
                    </button>
                  </div>
                )}
              </div>
            )}

            {customGuarantorMode && (
              <div className="grid gap-2 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f7faf8] p-3 sm:grid-cols-2 dark:border-emerald-400/15 dark:bg-emerald-950/25">
                <input
                  value={guarantorName}
                  onChange={(e) => setGuarantorName(e.target.value)}
                  placeholder="ФИО поручителя"
                  className="input"
                />
                <input
                  type="tel"
                  value={guarantorPhone}
                  onChange={(e) => setGuarantorPhone(formatPhoneMaskRu(e.target.value))}
                  placeholder="+7 (999) 123-45-67"
                  className="input"
                />
                <input
                  value={guarantorRelation}
                  onChange={(e) => setGuarantorRelation(e.target.value)}
                  placeholder="Кем приходится (необязательно)"
                  className="input sm:col-span-2"
                />
              </div>
            )}
          </div>
        </section>

        {/* 2. Товары */}
        <section className="card space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-[#0d2118] dark:text-white">
              Товары
            </h2>
            {p.suppliers && p.suppliers.length > 0 && (
              <select
                aria-label="Поставщик"
                value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}
                className="rounded-xl border border-[#0f2d1e]/[0.12] bg-[#f7faf8] px-3 py-1.5 text-xs font-medium text-[#0d2118] outline-none focus:border-[#19b965] dark:border-emerald-400/20 dark:bg-[#142c21] dark:text-emerald-100"
              >
                <option value="">Поставщик</option>
                {p.suppliers.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="space-y-3">
            {items.map((item, idx) => {
              const q = item.name.trim().toLowerCase();
              const catalogMatches =
                p.products.length > 0
                  ? p.products
                      .filter((pr) => !q || pr.name.toLowerCase().includes(q))
                      .slice(0, 8)
                  : [];

              return (
                <div
                  key={item.id}
                  className="space-y-2.5 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#fafcfb] p-3 dark:border-emerald-400/15 dark:bg-emerald-950/20"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#567164] dark:text-emerald-200/65">
                      Позиция {idx + 1}
                    </span>
                    {items.length > 1 && (
                      <button
                        type="button"
                        aria-label={"Удалить позицию " + (idx + 1)}
                        onClick={() => removeItemRow(idx)}
                        className="rounded-lg p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                      >
                        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                          <path d="M3 6h18M8 6V4h8v2m-9 0 1 14h8l1-14" />
                        </svg>
                      </button>
                    )}
                  </div>

                  {/* Название или поиск в каталоге */}
                  <div className="relative">
                    <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                      <svg
                        viewBox="0 0 24 24"
                        className="mr-2 size-4 shrink-0 text-slate-400"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <circle cx="11" cy="11" r="7" />
                        <path d="m21 21-4.3-4.3" />
                      </svg>
                      <input
                        type="text"
                        value={item.name}
                        onFocus={() => setOpenCatalogIdx(idx)}
                        onBlur={() => setTimeout(() => setOpenCatalogIdx((cur) => (cur === idx ? null : cur)), 150)}
                        onChange={(e) => {
                          updateItemRow(idx, { name: e.target.value });
                          setOpenCatalogIdx(idx);
                        }}
                        placeholder="Название или поиск в каталоге…"
                        className="w-full min-w-0 bg-transparent py-2.5 text-sm text-[#0d2118] outline-none placeholder:text-slate-400 dark:text-white"
                      />
                    </div>

                    {openCatalogIdx === idx && catalogMatches.length > 0 && (
                      <ul className="absolute z-30 mt-1 max-h-48 w-full overflow-y-auto rounded-2xl border border-[#0f2d1e]/[0.1] bg-white p-1 shadow-[0_12px_32px_rgba(13,33,24,0.14)] dark:border-emerald-400/20 dark:bg-[#10241b]">
                        {catalogMatches.map((pr) => (
                          <li key={pr.id}>
                            <button
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                updateItemRow(idx, {
                                  name: pr.name,
                                  price: rub(pr.price),
                                  purchasePrice: pr.purchasePrice ? rub(pr.purchasePrice) : item.purchasePrice,
                                });
                                setOpenCatalogIdx(null);
                              }}
                              className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-sm transition hover:bg-[#edf7f1] dark:hover:bg-emerald-950/70"
                            >
                              <span className="truncate font-medium text-[#0d2118] dark:text-white">
                                {pr.name}
                              </span>
                              <span className="shrink-0 text-xs font-semibold text-[#148f47] tabular-nums dark:text-emerald-300">
                                {formatRub(pr.price)}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  {/* Количество + Цена товара */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#567164] dark:text-emerald-200/70">
                        Количество
                      </span>
                      <input
                        type="number"
                        min={1}
                        step={1}
                        value={item.quantity}
                        onChange={(e) =>
                          updateItemRow(idx, {
                            quantity: Math.max(1, parseInt(e.target.value, 10) || 1),
                          })
                        }
                        className="input tabular-nums"
                      />
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-xs font-medium text-[#567164] dark:text-emerald-200/70">
                        Цена товара
                      </span>
                      <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                        <input
                          inputMode="decimal"
                          value={item.price}
                          onChange={(e) => updateItemRow(idx, { price: e.target.value })}
                          placeholder="0"
                          className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm tabular-nums text-[#0d2118] outline-none dark:text-white"
                        />
                        <span className="ml-1.5 text-sm text-slate-400">₽</span>
                      </div>
                    </label>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0f2d1e]/[0.07] pt-2.5 dark:border-emerald-400/15">
            <button
              type="button"
              onClick={addItemRow}
              className="inline-flex items-center gap-1 text-sm font-semibold text-[#148f47] hover:underline dark:text-emerald-300"
            >
              + Позиция
            </button>
            <button
              type="button"
              onClick={() => {
                setManualTotalOn((v) => !v);
                if (manualTotalOn) setManualTotalStr("");
              }}
              className={
                "inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1 text-xs font-medium transition " +
                (manualTotalOn
                  ? "bg-[#e6f6ed] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300"
                  : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-200/70")
              }
            >
              <svg viewBox="0 0 24 24" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M20.59 13.41 13.42 20.58a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82Z" />
                <line x1="7" y1="7" x2="7.01" y2="7" />
              </svg>
              Итоговая цена вручную
            </button>
          </div>

          {manualTotalOn && (
            <label className="block rounded-2xl border border-emerald-200/80 bg-[#edf7f1]/70 p-3 dark:border-emerald-800/70 dark:bg-emerald-950/35">
              <span className="mb-1 block text-xs font-medium text-[#148f47] dark:text-emerald-300">
                Итоговая цена договора (₽) — наценка посчитается автоматически
              </span>
              <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                <input
                  inputMode="decimal"
                  value={manualTotalStr}
                  onChange={(e) => setManualTotalStr(e.target.value)}
                  placeholder={priceK > 0 ? rub(priceK) : "0"}
                  className="w-full min-w-0 bg-transparent py-2 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none dark:text-white"
                />
                <span className="ml-1.5 text-sm text-slate-400">₽</span>
              </div>
            </label>
          )}
        </section>

        {/* 3. Условия */}
        <section className="card space-y-4">
          <h2 className="text-base font-semibold tracking-tight text-[#0d2118] dark:text-white">
            Условия
          </h2>

          {p.tariffs.length > 0 && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#567164] dark:text-emerald-200/70">
                Тариф
              </span>
              <select
                value={tariffSel}
                onChange={(e) => setTariffSel(e.target.value)}
                className="input"
              >
                <option value="auto">Подобрать автоматически</option>
                <option value="none">Без тарифа (вручную)</option>
                {p.tariffs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.minMonths}–{t.maxMonths} мес., {formatBp(t.markupBp)})
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Наценка */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">
                Наценка
              </span>
              <div className={segWrapCls}>
                <button
                  type="button"
                  onClick={() => {
                    setMarkupMode("%");
                    setManualMarkupRub("");
                  }}
                  className={segBtnCls(markupMode === "%")}
                >
                  %
                </button>
                <button
                  type="button"
                  onClick={() => setMarkupMode("₽")}
                  className={segBtnCls(markupMode === "₽")}
                >
                  ₽
                </button>
              </div>
            </div>

            {markupMode === "%" ? (
              <>
                <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                  <input
                    inputMode="decimal"
                    disabled={locked || manualTotalOn}
                    value={locked ? String(tariff!.markupBp / 100) : percent}
                    onChange={(e) => setPercent(e.target.value)}
                    placeholder="15"
                    className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none disabled:opacity-50 dark:text-white"
                  />
                  <span className="ml-1.5 text-sm text-slate-400">%</span>
                </div>
                {!locked && !manualTotalOn && (
                  <div className="flex flex-wrap gap-1.5">
                    {MARKUP_PILLS.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setPercent(String(v))}
                        className={pillCls(Number(percent) === v)}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                <input
                  inputMode="decimal"
                  disabled={locked || manualTotalOn}
                  value={manualMarkupRub}
                  onChange={(e) => setManualMarkupRub(e.target.value)}
                  placeholder="0"
                  className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none disabled:opacity-50 dark:text-white"
                />
                <span className="ml-1.5 text-sm text-slate-400">₽</span>
              </div>
            )}
          </div>

          {/* Срок */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">
                Срок
              </span>
              <div className={segWrapCls}>
                <button
                  type="button"
                  onClick={() => setTermMode("auto")}
                  className={segBtnCls(termMode === "auto")}
                >
                  Авто
                </button>
                <button
                  type="button"
                  onClick={() => setTermMode("flexible")}
                  className={segBtnCls(termMode === "flexible")}
                >
                  Гибкий
                </button>
              </div>
            </div>

            <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
              <input
                type="number"
                min={1}
                max={120}
                value={term}
                onChange={(e) => setTerm(Math.max(1, Math.min(120, parseInt(e.target.value, 10) || 1)))}
                className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none dark:text-white"
              />
              <span className="ml-1.5 text-sm text-slate-400">
                {effIntervalDays ? "плат." : "мес."}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {TERM_PILLS.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setTerm(m)}
                  className={pillCls(term === m)}
                >
                  {m}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setShowOffsetDays((v) => !v)}
                className={pillCls(showOffsetDays || offsetDays !== 0)}
              >
                + дни{offsetLabel}
              </button>
            </div>

            {showOffsetDays && termMode === "auto" && (
              <label className="block rounded-xl bg-[#f7faf8] p-2.5 dark:bg-emerald-950/25">
                <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                  Сдвиг даты первого платежа (дней)
                </span>
                <input
                  type="number"
                  min={-28}
                  max={60}
                  value={offsetDays}
                  onChange={(e) => setOffsetDays(parseInt(e.target.value, 10) || 0)}
                  className="input tabular-nums"
                />
              </label>
            )}

            {termMode === "flexible" && (
              <div className="grid gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f7faf8] p-3 sm:grid-cols-2 dark:border-emerald-400/15 dark:bg-emerald-950/25">
                <label className="block">
                  <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                    Дата первого платежа
                  </span>
                  <input
                    type="date"
                    value={customFirst}
                    onChange={(e) => setCustomFirst(e.target.value)}
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                    Интервал (дней, пусто = помесячно)
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={intervalDaysStr}
                    onChange={(e) => setIntervalDaysStr(e.target.value)}
                    placeholder="30"
                    className="input tabular-nums"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                    Режим округления
                  </span>
                  <select
                    value={mode}
                    onChange={(e) => setMode(e.target.value as "LAST" | "EQUAL")}
                    className="input"
                  >
                    <option value="LAST">Разница в последнем платеже</option>
                    <option value="EQUAL">Все платежи равные</option>
                  </select>
                </label>
              </div>
            )}
          </div>

          {/* Первоначальный взнос */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">
                Первоначальный взнос
              </span>
              <div className={segWrapCls}>
                <button
                  type="button"
                  onClick={() => {
                    if (downMode === "%" && downK > 0) setDownRub(rub(downK));
                    setDownMode("₽");
                  }}
                  className={segBtnCls(downMode === "₽")}
                >
                  ₽
                </button>
                <button
                  type="button"
                  onClick={() => setDownMode("%")}
                  className={segBtnCls(downMode === "%")}
                >
                  %
                </button>
              </div>
            </div>

            {downMode === "₽" ? (
              <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                <input
                  inputMode="decimal"
                  value={downRub}
                  onChange={(e) => setDownRub(e.target.value)}
                  placeholder="0"
                  className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none dark:text-white"
                />
                <span className="ml-1.5 text-sm text-slate-400">₽</span>
              </div>
            ) : (
              <div className="flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
                <input
                  inputMode="decimal"
                  value={downPercent}
                  onChange={(e) => setDownPercent(e.target.value)}
                  placeholder="0"
                  className="w-full min-w-0 bg-transparent py-2.5 text-right text-sm font-semibold tabular-nums text-[#0d2118] outline-none dark:text-white"
                />
                <span className="ml-1.5 text-sm text-slate-400">%</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-1.5">
              {DOWN_PILLS.map((pct) => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => {
                    if (downMode === "%") {
                      setDownPercent(String(pct));
                    } else {
                      const computed = computeDownPaymentFromPercent(priceK, pct);
                      setDownRub(computed > 0 ? rub(computed) : "");
                      if (priceK <= 0) {
                        setDownMode("%");
                        setDownPercent(String(pct));
                      }
                    }
                  }}
                  className={pillCls(downMode === "%" && Number(downPercent) === pct)}
                >
                  {pct}%
                </button>
              ))}
              {downMode === "%" && downK > 0 && (
                <span className="muted ml-1 text-xs tabular-nums">= {formatRub(downK)}</span>
              )}
            </div>
          </div>

          {/* Касса для первого взноса — показываем сразу, когда взнос > 0 */}
          {downK > 0 && p.cashboxes.length > 0 && (
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">
                Касса для первого взноса *
              </span>
              <select
                name="cashboxId"
                required
                value={cashboxId}
                onChange={(e) => setCashboxId(e.target.value)}
                className="input"
              >
                {p.cashboxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}

          {/* Дата начала */}
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">
              Дата начала
            </span>
            <input
              name="startDate"
              type="date"
              value={start}
              onChange={(e) => {
                const v = e.target.value;
                setStart(v);
                if (v) setCustomFirst(toISODate(addMonths(parseDate(v), 1)));
              }}
              className="input"
            />
          </label>

          {/* Live preview summary box inside «Условия» */}
          <div className="rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4f8f5] p-3.5 dark:border-emerald-400/15 dark:bg-emerald-950/35">
            {result.error ? (
              <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{result.error}</p>
            ) : !result.calc ? (
              <div className="space-y-1">
                <div className="text-sm font-medium text-[#3b5247] dark:text-emerald-100/85">
                  Платёж — после товаров и срока
                </div>
                {missingFields.length > 0 && (
                  <div className="text-xs text-[#567164] dark:text-emerald-200/65">
                    Осталось:{" "}
                    <span className="font-semibold text-[#0d2118] dark:text-white">
                      {missingFields.join(", ")}
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-baseline justify-between gap-2">
                  <div>
                    <div className="muted text-xs">{paymentFreqLabel}</div>
                    <div className="text-2xl font-bold tabular-nums text-[#148f47] dark:text-emerald-300">
                      {formatRub(result.calc.monthly)}
                    </div>
                    {result.calc.lastPayment !== result.calc.monthly && (
                      <div className="muted text-xs">
                        последний — {formatRub(result.calc.lastPayment)}
                      </div>
                    )}
                  </div>
                  <div className="text-right text-xs">
                    <div className="muted">Итого договор</div>
                    <div className="text-sm font-bold tabular-nums text-[#0d2118] dark:text-white">
                      {formatRub(result.calc.total)}
                    </div>
                  </div>
                </div>

                <dl className="grid grid-cols-2 gap-1.5 border-t border-[#0f2d1e]/[0.07] pt-2 text-xs dark:border-emerald-400/15">
                  <dt className="muted">Наценка</dt>
                  <dd className="text-right tabular-nums">
                    {formatRub(result.calc.markup)}{" "}
                    <span className="muted">({formatBp(result.calc.markupOfPriceBp)})</span>
                  </dd>
                  <dt className="muted">Первый взнос</dt>
                  <dd className="text-right tabular-nums">{formatRub(downK)}</dd>
                  <dt className="muted">В рассрочку</dt>
                  <dd className="text-right tabular-nums">{formatRub(result.calc.financed)}</dd>
                  {p.finance && itemsSummary.totalPurchaseK > 0 && (
                    <>
                      <dt className="muted">Маржа</dt>
                      <dd className="text-right font-medium tabular-nums text-[#148f47] dark:text-emerald-300">
                        {formatRub(result.calc.total - itemsSummary.totalPurchaseK)}
                      </dd>
                    </>
                  )}
                </dl>

                {missingFields.length > 0 && (
                  <div className="text-xs text-amber-700 dark:text-amber-300">
                    Осталось: <span className="font-semibold">{missingFields.join(", ")}</span>
                  </div>
                )}

                <p className="muted text-[11px]">
                  Наценка фиксируется сейчас и не меняется: 0% процентов и без штрафов за просрочку.
                </p>
              </div>
            )}

            {/* График + округление */}
            <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-[#0f2d1e]/[0.07] bg-white px-3 py-2 dark:border-emerald-400/15 dark:bg-[#0d1f17]">
              <button
                type="button"
                disabled={!result.calc}
                onClick={() => setShowSchedule((v) => !v)}
                className="text-left text-xs disabled:opacity-60"
              >
                <span className="font-semibold text-[#0d2118] dark:text-white">График</span>{" "}
                <span className="muted">
                  {result.calc
                    ? String(result.sched.length) + " плат. · с " + formatDate(parseDate(firstDueDate))
                    : "после товаров и срока"}
                </span>
              </button>
              <select
                aria-label="Округление платежа"
                value={roundTo}
                onChange={(e) => setRoundTo(parseInt(e.target.value, 10))}
                className="bg-transparent text-xs font-medium text-[#3b5247] outline-none dark:text-emerald-200"
              >
                {ROUND_OPTIONS.map(([val, lbl]) => (
                  <option key={val} value={val}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>

            {showSchedule && result.calc && (
              <div className="mt-2 max-h-56 overflow-y-auto rounded-xl border border-[#0f2d1e]/[0.08] bg-white dark:border-emerald-400/15 dark:bg-[#0d1f17]">
                <table className="tbl">
                  <tbody>
                    {result.sched.map((s) => (
                      <tr key={s.index}>
                        <td className="muted">{s.index}</td>
                        <td>{formatDate(s.dueDate)}</td>
                        <td className="text-right tabular-nums">{formatRub(s.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Доп. параметры (инвестор, менеджер, база наценки, закупка) */}
          <div>
            <button
              type="button"
              onClick={() => setShowExtra((v) => !v)}
              className="text-xs font-medium text-[#567164] hover:text-[#148f47] dark:text-emerald-200/65 dark:hover:text-emerald-300"
            >
              {showExtra
                ? "Скрыть дополнительные параметры"
                : "+ Дополнительно (инвестор, менеджер, база наценки, перенос)"}
            </button>

            {showExtra && (
              <div className="mt-2.5 grid gap-3 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f7faf8] p-3 sm:grid-cols-2 dark:border-emerald-400/15 dark:bg-emerald-950/25">
                <label className="block">
                  <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                    База наценки
                  </span>
                  <select
                    value={base}
                    onChange={(e) => setBase(e.target.value as MarkupBaseT)}
                    className="input"
                  >
                    <option value="REMAINDER">На остаток после взноса</option>
                    <option value="PRICE">На всю цену товара</option>
                  </select>
                </label>

                {p.managers.length > 0 && (
                  <label className="block">
                    <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                      Менеджер
                    </span>
                    <select name="managerId" defaultValue="" className="input">
                      <option value="">— текущий / клиента —</option>
                      {p.managers.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {p.finance && p.investors.length > 0 && (
                  <label className="block">
                    <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                      Финансирование / инвестор
                    </span>
                    <select
                      name="investorId"
                      defaultValue={p.investorMode === "POOL" ? "pool" : "own"}
                      className="input"
                    >
                      <option value="own">Свои средства</option>
                      <option value="pool">Распределить между инвесторами (пул)</option>
                      {p.investors.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {p.stages && p.stages.length > 0 && (
                  <label className="block">
                    <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                      Стадия
                    </span>
                    <select name="stageId" defaultValue="" className="input">
                      <option value="">— по умолчанию —</option>
                      {p.stages.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                <label className="block">
                  <span className="mb-1 block text-xs text-[#567164] dark:text-emerald-200/70">
                    Оплачено ранее (при переносе), ₽
                  </span>
                  <input name="migratedPaid" inputMode="decimal" placeholder="0" className="input" />
                </label>

                {p.finance && p.cashboxes.length > 0 && itemsSummary.totalPurchaseK > 0 && (
                  <label className="flex items-center gap-2 text-xs text-[#3b5247] sm:col-span-2 dark:text-emerald-100/80">
                    <input type="checkbox" name="purchaseFromCash" />
                    Списать закупку ({formatRub(itemsSummary.totalPurchaseK)}) из кассы
                  </label>
                )}
              </div>
            )}
          </div>
        </section>

        {/* 4. Примечание */}
        <section className="card space-y-2">
          <h2 className="text-base font-semibold tracking-tight text-[#0d2118] dark:text-white">
            Примечание
          </h2>
          <textarea
            name="notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Договорённости, особенности сделки, контакты…"
            className="input"
          />
        </section>

        {p.blacklistWarning && (
          <label className="flex items-start gap-2 rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
            <input type="checkbox" name="ackBlacklist" className="mt-1" />
            Клиент в чёрном списке другой компании — понимаю риск
          </label>
        )}

        {submitError && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs text-white">
              !
            </span>
            <span>{submitError}</span>
          </div>
        )}

        {/* 5. Bottom summary bar + primary button */}
        <div className="card space-y-3">
          <div className="flex items-center justify-between gap-2 text-sm">
            {result.calc ? (
              <>
                <div>
                  <div className="muted text-xs">{paymentShortLabel}</div>
                  <div className="text-lg font-bold tabular-nums text-[#148f47] dark:text-emerald-300">
                    {formatRub(result.calc.monthly)}
                  </div>
                </div>
                <div className="text-right">
                  <div className="muted text-xs">Итого</div>
                  <div className="font-semibold tabular-nums text-[#0d2118] dark:text-white">
                    {formatRub(result.calc.total)}
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-0.5">
                <div className="text-xs font-medium text-[#3b5247] dark:text-emerald-100/85">
                  Платёж — после товаров и срока
                </div>
                {missingFields.length > 0 && (
                  <div className="text-xs text-[#567164] dark:text-emerald-200/65">
                    Осталось:{" "}
                    <span className="font-semibold text-[#0d2118] dark:text-white">
                      {missingFields.join(", ")}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>

          <button type="submit" disabled={pending} className="btn w-full py-3">
            {pending ? "Создаём договор…" : "Создать договор"}
          </button>

          <button
            type="button"
            onClick={handleCancelClick}
            className="btn-sec w-full py-2.5"
          >
            Отмена
          </button>
        </div>
      </form>

      <UnsavedChangesModal
        open={showUnsavedModal}
        onCloseConfirm={() => {
          setShowUnsavedModal(false);
          if (p.onCancel) p.onCancel();
          else router.back();
        }}
        onStay={() => setShowUnsavedModal(false)}
      />
    </>
  );
}

function safe<T>(f: () => T, d: T): T {
  try {
    return f();
  } catch {
    return d;
  }
}
