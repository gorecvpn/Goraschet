"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ListRowLink, RowMenu, type SheetItem } from "@/components/lists/ListKit";

export type ContractTabId = "overview" | "schedule" | "payments" | "work" | "details";

const ContractDetailContext = createContext<{
  tab: ContractTabId;
  setTab: (t: ContractTabId) => void;
  openPay: () => void;
  canPay: boolean;
} | null>(null);

export function ContractPayButton({
  className = "btn",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(ContractDetailContext);
  if (!ctx?.canPay) return null;
  return (
    <button type="button" onClick={ctx.openPay} className={className}>
      {children}
    </button>
  );
}

export function ContractTabButton({
  to,
  className = "",
  children,
}: {
  to: ContractTabId;
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(ContractDetailContext);
  return (
    <button type="button" onClick={() => ctx?.setTab(to)} className={className}>
      {children}
    </button>
  );
}

const VALID_TABS = new Set<ContractTabId>(["overview", "schedule", "payments", "work", "details"]);

export function ContractDetailView({
  initialTab,
  syncUrl = true,
  onPrint,
  contractId,
  contractNumber,
  statusLabel,
  statusTone,
  clientId,
  clientName,
  clientPhoneFormatted,
  clientPhoneRaw,
  waUrl,
  productName,
  canPay,
  canPayoff,
  canCancel,
  paymentsCount,
  counts,
  paymentForm,
  overview,
  schedule,
  payments,
  work,
  details,
}: {
  initialTab?: string;
  syncUrl?: boolean;
  onPrint?: () => void;
  contractId: string;
  contractNumber: string;
  statusLabel: string;
  statusTone: "green" | "red" | "blue" | "slate";
  clientId: string;
  clientName: string;
  clientPhoneFormatted: string;
  clientPhoneRaw: string;
  waUrl: string;
  productName: string;
  canPay: boolean;
  canPayoff: boolean;
  canCancel: boolean;
  paymentsCount: number;
  counts: { schedule: number; payments: number; work: number };
  paymentForm?: ReactNode;
  overview: ReactNode;
  schedule: ReactNode;
  payments: ReactNode;
  work: ReactNode;
  details: ReactNode;
}) {
  const startTab: ContractTabId =
    initialTab && VALID_TABS.has(initialTab as ContractTabId)
      ? (initialTab as ContractTabId)
      : "overview";
  const [tab, setTabState] = useState<ContractTabId>(startTab);
  const payDialogRef = useRef<HTMLDialogElement>(null);

  const setTab = (next: ContractTabId) => {
    setTabState(next);
    if (syncUrl && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "overview") url.searchParams.delete("tab");
      else url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const openPay = () => {
    if (!canPay) return;
    payDialogRef.current?.showModal();
  };

  const jumpToDetailsSection = (sectionId: string) => {
    setTab("details");
    if (typeof window !== "undefined") {
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  };

  // Close payment dialog automatically after a payment is recorded and router refreshes
  useEffect(() => {
    if (payDialogRef.current?.open) {
      payDialogRef.current.close();
    }
  }, [paymentsCount]);

  const badgeToneClass =
    statusTone === "green"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/60"
      : statusTone === "red"
        ? "bg-rose-50 text-rose-700 ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/60"
        : statusTone === "blue"
          ? "bg-sky-50 text-sky-700 ring-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:ring-sky-800/60"
          : "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-700";

  const menuItems: SheetItem[] = [
    {
      label: "Открыть PDF договора",
      href: "/api/contracts/" + contractId + "/pdf?inline=1",
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      ),
    },
    {
      label: "Скачать PDF договора",
      href: "/api/contracts/" + contractId + "/pdf",
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" />
        </svg>
      ),
    },
    {
      label: "Печать договора",
      ...(onPrint ? { onClick: onPrint } : { href: "/contracts/" + contractId + "/print" }),
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <rect x="6" y="14" width="12" height="8" />
        </svg>
      ),
    },
    {
      label: "Карточка клиента",
      href: "/clients/" + clientId,
      hint: clientName,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20a8 8 0 0 1 16 0" />
        </svg>
      ),
    },
    {
      label: "Позвонить клиенту",
      href: "tel:+" + clientPhoneRaw,
      external: true,
      hint: clientPhoneFormatted,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92Z" />
        </svg>
      ),
    },
    {
      label: "Написать в WhatsApp",
      href: waUrl,
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
        </svg>
      ),
    },
  ];

  if (canPayoff) {
    menuItems.push({
      label: "Досрочное погашение",
      onClick: () => jumpToDetailsSection("payoff-section"),
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      ),
    });
  }
  if (canCancel) {
    menuItems.push({
      label: "Отменить договор",
      onClick: () => jumpToDetailsSection("cancel-section"),
      danger: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="m15 9-6 6M9 9l6 6" />
        </svg>
      ),
    });
  }

  const tabs: { id: ContractTabId; label: string; count?: number; icon: ReactNode }[] = [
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
      count: counts.schedule,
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
      count: counts.payments,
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
      count: counts.work > 0 ? counts.work : undefined,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92Z" />
        </svg>
      ),
    },
    {
      id: "details",
      label: "Детали",
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
        </svg>
      ),
    },
  ];

  return (
    <ContractDetailContext.Provider value={{ tab, setTab, openPay, canPay }}>
      <div className="space-y-4">
        {/* Compact banking header */}
        <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
          <ListRowLink
            href="/contracts"
            aria-label="К списку договоров"
            className="-ml-1.5 flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#e6f3ec] hover:text-[#148f47] dark:text-emerald-200/70 dark:hover:bg-emerald-950/60"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </ListRowLink>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">
                {contractNumber}
              </h1>
              <span className={"inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ring-inset " + badgeToneClass}>
                {statusLabel}
              </span>
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-emerald-100/60 sm:text-sm">
              {clientName} · {productName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {onPrint ? (
              <button
                type="button"
                onClick={onPrint}
                aria-label="Скачать PDF договора"
                title="Скачать PDF договора"
                className="flex h-11 cursor-pointer items-center gap-1.5 rounded-2xl border border-[#0f2d1e]/10 bg-white px-3 text-xs font-semibold text-[#0d2118] shadow-sm touch-manipulation transition hover:bg-[#f4fbf7] hover:text-[#148f47] dark:border-emerald-400/20 dark:bg-emerald-950/40 dark:text-emerald-100 dark:hover:bg-emerald-950/70"
              >
                <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                  <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
                </svg>
                <span>PDF</span>
              </button>
            ) : (
              <a
                href={"/api/contracts/" + contractId + "/pdf"}
                aria-label="Скачать PDF договора"
                title="Скачать PDF договора"
                className="flex h-11 items-center gap-1.5 rounded-2xl border border-[#0f2d1e]/10 bg-white px-3 text-xs font-semibold text-[#0d2118] shadow-sm touch-manipulation transition hover:bg-[#f4fbf7] hover:text-[#148f47] dark:border-emerald-400/20 dark:bg-emerald-950/40 dark:text-emerald-100 dark:hover:bg-emerald-950/70"
              >
                <svg viewBox="0 0 24 24" className="size-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                  <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
                </svg>
                <span>PDF</span>
              </a>
            )}
            {canPay && (
              <button
                type="button"
                onClick={openPay}
                aria-label="Принять оплату"
                title="Принять оплату"
                className="flex size-11 cursor-pointer items-center justify-center rounded-2xl bg-[#16a34a] text-white shadow-sm shadow-emerald-600/20 touch-manipulation transition hover:bg-[#138a40] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </button>
            )}
            <RowMenu
              label="Действия с договором"
              title={"Договор " + contractNumber}
              subtitle={clientName + " · " + productName}
              items={menuItems}
            />
          </div>
        </div>

        {/* Single-row scrollable horizontal tabs */}
        <div
          role="tablist"
          aria-label="Разделы договора"
          className="-mx-3 flex gap-1 overflow-x-auto border-b border-[#0f2d1e]/[0.08] px-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-emerald-400/15 sm:mx-0 sm:px-0"
        >
          {tabs.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTab(t.id)}
                className={
                  "flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm touch-manipulation transition " +
                  (active
                    ? "border-[#16a34a] font-semibold text-slate-900 dark:border-emerald-400 dark:text-white"
                    : "border-transparent font-medium text-slate-500 hover:text-slate-800 dark:text-emerald-100/60 dark:hover:text-emerald-100")
                }
              >
                <span className={active ? "text-[#148f47] dark:text-emerald-400" : "opacity-75"}>{t.icon}</span>
                <span>{t.label}</span>
                {t.count !== undefined && (
                  <span
                    className={
                      "rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums leading-none " +
                      (active
                        ? "bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/80 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-emerald-100/65")
                    }
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Active tab panel */}
        <div role="tabpanel">
          {tab === "overview" && overview}
          {tab === "schedule" && schedule}
          {tab === "payments" && payments}
          {tab === "work" && work}
          {tab === "details" && details}
        </div>

        {/* 1-tap Payment Dialog */}
        {canPay && paymentForm && (
          <dialog
            ref={payDialogRef}
            className="modal"
            onClick={(e) => {
              if (e.target === payDialogRef.current) payDialogRef.current?.close();
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
              <div>
                <h3 className="font-semibold">Принять оплату</h3>
                <p className="muted text-xs">{contractNumber} · {clientName}</p>
              </div>
              <button
                type="button"
                aria-label="Закрыть"
                className="rounded-lg px-2 py-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                onClick={() => payDialogRef.current?.close()}
              >
                ✕
              </button>
            </div>
            <div className="max-h-[80vh] overflow-y-auto p-5">{paymentForm}</div>
          </dialog>
        )}
      </div>
    </ContractDetailContext.Provider>
  );
}
