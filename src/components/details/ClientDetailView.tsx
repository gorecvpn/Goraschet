"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { AppLink } from "@/components/AppNavigationContext";
import { Avatar, ListRowLink, RowMenu, type SheetItem } from "@/components/lists/ListKit";

export type ClientTabId = "overview" | "contracts" | "payments" | "work" | "data";

const ClientTabContext = createContext<{
  tab: ClientTabId;
  setTab: (t: ClientTabId) => void;
} | null>(null);

export function ClientTabButton({
  to,
  className = "",
  children,
}: {
  to: ClientTabId;
  className?: string;
  children: ReactNode;
}) {
  const ctx = useContext(ClientTabContext);
  return (
    <button
      type="button"
      onClick={() => ctx?.setTab(to)}
      className={className}
    >
      {children}
    </button>
  );
}

const VALID_TABS = new Set<ClientTabId>(["overview", "contracts", "payments", "work", "data"]);

export function ClientDetailView({
  initialTab,
  syncUrl = true,
  clientId,
  fullName,
  phoneFormatted,
  phoneRaw,
  age,
  createdLabel,
  managerName,
  blacklisted,
  cabinetUrl,
  waGreetingUrl,
  payHref,
  canManage,
  blacklistHref,
  counts,
  overview,
  contracts,
  payments,
  work,
  data,
}: {
  initialTab?: string;
  syncUrl?: boolean;
  clientId: string;
  fullName: string;
  phoneFormatted: string;
  phoneRaw: string;
  age: number | null;
  createdLabel: string;
  managerName?: string | null;
  blacklisted: boolean;
  cabinetUrl: string;
  waGreetingUrl: string;
  payHref: string | null;
  canManage: boolean;
  blacklistHref: string;
  counts: { contracts: number; payments: number; work: number };
  overview: ReactNode;
  contracts: ReactNode;
  payments: ReactNode;
  work: ReactNode;
  data: ReactNode;
}) {
  const startTab: ClientTabId =
    initialTab && VALID_TABS.has(initialTab as ClientTabId)
      ? (initialTab as ClientTabId)
      : "overview";
  const [tab, setTabState] = useState<ClientTabId>(startTab);
  const [copied, setCopied] = useState(false);

  const setTab = (next: ClientTabId) => {
    setTabState(next);
    if (syncUrl && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      if (next === "overview") url.searchParams.delete("tab");
      else url.searchParams.set("tab", next);
      window.history.replaceState(null, "", url.toString());
    }
  };

  const menuItems: SheetItem[] = [];
  if (canManage) {
    menuItems.push({
      label: "Новый договор",
      href: "/contracts/new?clientId=" + clientId,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M12 5v14M5 12h14" />
        </svg>
      ),
    });
  }
  menuItems.push(
    {
      label: "Позвонить",
      href: "tel:+" + phoneRaw,
      external: true,
      hint: phoneFormatted,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92Z" />
        </svg>
      ),
    },
    {
      label: "Написать в WhatsApp",
      href: waGreetingUrl,
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5Z" />
        </svg>
      ),
    },
    {
      label: "Акт сверки PDF",
      href: "/api/clients/" + clientId + "/reconciliation-pdf",
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M12 18v-6M9 15l3 3 3-3" />
        </svg>
      ),
    },
    {
      label: "Открыть кабинет клиента",
      href: cabinetUrl,
      external: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14 21 3" />
        </svg>
      ),
    },
    {
      label: "Скопировать ссылку на кабинет",
      onClick: () => {
        if (typeof navigator !== "undefined" && navigator.clipboard) {
          void navigator.clipboard.writeText(cabinetUrl);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      },
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect x="9" y="9" width="13" height="13" rx="2" />
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
        </svg>
      ),
    },
  );
  if (canManage) {
    menuItems.push({
      label: blacklisted ? "Проверить в чёрном списке" : "В чёрный список",
      href: blacklistHref,
      danger: true,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
          <circle cx="12" cy="12" r="9" />
          <path d="m4.9 4.9 14.2 14.2" />
        </svg>
      ),
    });
  }

  const tabs: { id: ClientTabId; label: string; count?: number; icon: ReactNode }[] = [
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
      id: "contracts",
      label: "Договоры",
      count: counts.contracts,
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
          <path d="M14 2v6h6M8 13h8M8 17h5" />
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
      id: "data",
      label: "Данные",
      icon: (
        <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
          <circle cx="12" cy="8" r="4" />
          <path d="M4 20a8 8 0 0 1 16 0" />
        </svg>
      ),
    },
  ];

  return (
    <ClientTabContext.Provider value={{ tab, setTab }}>
      <div className="space-y-4">
        {/* Compact banking header */}
        <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
          <ListRowLink
            href="/clients"
            aria-label="К списку клиентов"
            className="-ml-1.5 flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#e6f3ec] hover:text-[#148f47] dark:text-emerald-200/70 dark:hover:bg-emerald-950/60"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </ListRowLink>
          <Avatar name={fullName} tone={blacklisted ? "red" : "default"} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-lg font-bold tracking-tight sm:text-xl">{fullName}</h1>
              {blacklisted && (
                <span className="inline-flex shrink-0 items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:ring-rose-800/60">
                  В ЧС
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-emerald-100/60 sm:text-sm">
              <a href={"tel:+" + phoneRaw} className="hover:text-[#148f47] dark:hover:text-emerald-300">
                {phoneFormatted}
              </a>
              {age != null ? " · " + age + " лет" : ""}
              <span className="hidden sm:inline"> · клиент с {createdLabel}</span>
            </p>
            <p className="truncate text-xs text-slate-400 dark:text-emerald-100/45 sm:hidden">
              клиент с {createdLabel}{managerName ? " · " + managerName : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <a
              href={"/api/clients/" + clientId + "/reconciliation-pdf"}
              title="Акт сверки PDF"
              className="btn-sec btn-sm hidden items-center gap-1 sm:inline-flex"
            >
              Акт сверки PDF
            </a>
            {payHref ? (
              <AppLink
                href={payHref}
                aria-label="Принять оплату"
                title="Принять оплату"
                className="flex size-11 items-center justify-center rounded-2xl bg-[#16a34a] text-white shadow-sm shadow-emerald-600/20 transition hover:bg-[#138a40] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </AppLink>
            ) : canManage ? (
              <AppLink
                href={"/contracts/new?clientId=" + clientId}
                aria-label="Новый договор"
                title="Новый договор"
                className="flex size-11 items-center justify-center rounded-2xl bg-[#16a34a] text-white shadow-sm shadow-emerald-600/20 transition hover:bg-[#138a40] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
                  <path d="M12 5v14M5 12h14" />
                </svg>
              </AppLink>
            ) : null}
            <RowMenu
              label="Действия с клиентом"
              title={fullName}
              subtitle={phoneFormatted}
              items={menuItems}
            />
          </div>
        </div>

        {copied && (
          <div className="rounded-xl bg-[#e6f3ec] px-3 py-2 text-xs font-medium text-[#148f47] dark:bg-emerald-950/60 dark:text-emerald-300">
            Ссылка на кабинет клиента скопирована
          </div>
        )}

        {/* Single-row scrollable horizontal tabs */}
        <div
          role="tablist"
          aria-label="Разделы карточки клиента"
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
          {tab === "contracts" && contracts}
          {tab === "payments" && payments}
          {tab === "work" && work}
          {tab === "data" && data}
        </div>
      </div>
    </ClientTabContext.Provider>
  );
}
