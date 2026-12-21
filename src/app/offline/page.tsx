"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
import { PwaLockGate } from "@/components/pwa/PwaLockGate";
import { UsersIcon } from "@/components/NavIcon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { SearchBox } from "@/components/lists/ListKit";
import {
  clearOfflineData,
  enqueueOfflineOp,
  listOfflineQueue,
  loadOfflineSnapshot,
  markOfflineOpError,
  OFFLINE_QUEUE_EVENT,
  registerBackgroundSync,
  removeOfflineOps,
  saveOfflineSnapshot,
  withCrossTabSyncLock,
} from "@/lib/offlineDb";
import {
  applyOfflineQueueToSnapshot,
  fetchWithTimeout,
  isInstalledPwa,
  parseOfflineTabParam,
  reconcileSyncResults,
  type OfflineContract,
  type OfflineQueueItem,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
  type OfflineTabId,
} from "@/lib/offlineSyncPure";
import { buildOfflineContractPrintHtml, buildOfflineCsvExport } from "@/lib/offlineExports";
import { formatRub } from "@/lib/money";
import {
  formatIsoDateRu,
  todayLocalIso,
  type OfflineContractPrefill,
  type OfflineViewCtx,
} from "@/components/offline/offlineHelpers";
import { OfflineDashboardTab, OfflineTodayTab } from "@/components/offline/OfflineDashboardTab";
import { OfflineClientsTab } from "@/components/offline/OfflineClientsTab";
import { OfflineContractsTab } from "@/components/offline/OfflineContractsTab";
import {
  OfflineCashboxesTab,
  OfflineJournalTab,
  OfflinePaymentsTab,
} from "@/components/offline/OfflinePaymentsTab";
import { OfflineDebtorsTab } from "@/components/offline/OfflineDebtorsTab";
import { OfflineCalculatorTab } from "@/components/offline/OfflineCalculatorTab";
import { OfflineProfitTab, OfflineReportsTab } from "@/components/offline/OfflineAnalyticsTabs";
import {
  OfflineInvestorsTab,
  OfflineProductsTab,
  OfflineShowcaseTab,
  OfflineSuppliersTab,
} from "@/components/offline/OfflineCatalogTabs";
import {
  OfflineAboutTab,
  OfflineApplicationsTab,
  OfflineAuditTab,
  OfflineBlacklistTab,
  OfflineDeveloperTab,
  OfflineExportTab,
  OfflineRemindersTab,
  OfflineSalaryTab,
  OfflineSettingsTab,
  OfflineStaffTab,
} from "@/components/offline/OfflineOperationsTabs";

type MenuGroupItem = {
  id: OfflineTabId;
  label: string;
  icon: string;
  group: string;
  ownerOnly?: boolean;
  financeOnly?: boolean;
};

// 100% parity with src/components/Nav.tsx (all 7 groups, all 25 items)
const OFFLINE_NAV: MenuGroupItem[] = [
  { id: "dashboard", label: "Главная", icon: "◎", group: "Работа" },
  { id: "clients", label: "Клиенты", icon: "☺", group: "Работа" },
  { id: "contracts", label: "Договоры", icon: "▤", group: "Работа" },
  { id: "payment", label: "Оплаты", icon: "₽", group: "Работа" },
  { id: "calculator", label: "Калькулятор", icon: "∑", group: "Работа" },

  { id: "today", label: "Входящие", icon: "◫", group: "Сегодня" },
  { id: "debtors", label: "Должники", icon: "⚑", group: "Сегодня" },

  { id: "reports", label: "Отчёты", icon: "▦", group: "Учёт", ownerOnly: true },
  { id: "profit", label: "Прибыль", icon: "↗", group: "Учёт", ownerOnly: true },
  { id: "investors", label: "Инвесторы", icon: "◇", group: "Учёт", ownerOnly: true },

  { id: "products", label: "Товары", icon: "◰", group: "Каталог" },
  { id: "suppliers", label: "Поставщики", icon: "⛟", group: "Каталог", financeOnly: true },
  { id: "showcase", label: "Витрина", icon: "◈", group: "Каталог" },

  { id: "cashboxes", label: "Кассы", icon: "▣", group: "Деньги" },
  { id: "journal", label: "Движение денег", icon: "⇅", group: "Деньги" },

  { id: "staff", label: "Сотрудники", icon: "♟", group: "Персонал", ownerOnly: true },
  { id: "salary", label: "Зарплата", icon: "◷", group: "Персонал", ownerOnly: true },

  { id: "applications", label: "Заявки", icon: "✉", group: "Настройки" },
  { id: "reminders", label: "Напоминания", icon: "✆", group: "Настройки" },
  { id: "blacklist", label: "Чёрный список", icon: "⊘", group: "Настройки" },
  { id: "settings", label: "Настройки", icon: "⚙", group: "Настройки" },
  { id: "developer", label: "API", icon: "⌘", group: "Настройки", ownerOnly: true },
  { id: "audit", label: "Журнал действий", icon: "≡", group: "Настройки", ownerOnly: true },
  { id: "export", label: "Выгрузка и импорт", icon: "⇵", group: "Настройки", ownerOnly: true },
  { id: "about", label: "О приложении", icon: "ℹ", group: "Настройки" },
];

export default function OfflinePage() {
  const [pwaChecked, setPwaChecked] = useState(false);
  const [isPwa, setIsPwa] = useState(false);
  const [online, setOnline] = useState(true);
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [queue, setQueue] = useState<OfflineQueueItem[]>([]);
  const [tab, setTab] = useState<OfflineTabId>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [globalQuery, setGlobalQuery] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Cross-tab presets (e.g. Pay button -> Payments tab; Calculator -> New Contract)
  const [presetPayContractId, setPresetPayContractId] = useState<string | null>(null);
  const [presetPayAmount, setPresetPayAmount] = useState<number | null>(null);
  const [contractPrefill, setContractPrefill] = useState<OfflineContractPrefill | null>(null);

  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") {
      triggerHaptic(15);
      playSuccessSound();
    } else {
      triggerHaptic(40);
    }
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(t);
  }, [notice]);

  const reloadLocal = useCallback(async () => {
    try {
      const [snap, q] = await Promise.all([loadOfflineSnapshot(), listOfflineQueue()]);
      if (snap) setSnapshot(snap);
      setQueue(q);
    } catch {
      // ignore
    }
  }, []);

  const refreshSnapshotFromServer = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setRefreshing(true);
    try {
      const res = await fetchWithTimeout("/api/offline/snapshot", { credentials: "same-origin" }, 10000);
      if (res.ok) {
        const data = (await res.json()) as OfflineSnapshot;
        await saveOfflineSnapshot(data);
        setSnapshot(data);
      }
    } catch {
      // ignore offline
    } finally {
      setRefreshing(false);
    }
  }, []);

  const syncQueueNow = useCallback(async () => {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    setSyncing(true);
    try {
      await withCrossTabSyncLock(async () => {
        const cur = await listOfflineQueue();
        const pending = cur.filter((x) => x.status === "pending");
        if (pending.length === 0) return;
        const res = await fetchWithTimeout(
          "/api/offline/sync",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            credentials: "same-origin",
            body: JSON.stringify({ ops: pending }),
          },
          15000,
        );
        if (!res.ok) return;
        const json = (await res.json()) as { results?: OfflineSyncResultItem[] };
        if (Array.isArray(json.results)) {
          const summary = reconcileSyncResults(cur, json.results);
          if (summary.removedOpIds.length > 0) await removeOfflineOps(summary.removedOpIds);
          for (const item of summary.remainingQueue) {
            if (item.status === "error" && item.error) {
              await markOfflineOpError(item.opId, item.error);
            }
          }
          await reloadLocal();
          if (summary.appliedCount > 0) {
            await refreshSnapshotFromServer();
            showNotice("ok", `Синхронизировано операций: ${summary.appliedCount}`);
          }
        }
      });
    } catch {
      // keep pending in queue
    } finally {
      setSyncing(false);
    }
  }, [reloadLocal, refreshSnapshotFromServer, showNotice]);

  useEffect(() => {
    setIsPwa(isInstalledPwa());
    setPwaChecked(true);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    const requested = typeof window !== "undefined" ? parseOfflineTabParam(window.location.search) : null;
    if (requested) setTab(requested === "more" ? "settings" : requested);
    void reloadLocal();
    if (typeof navigator !== "undefined" && navigator.onLine) {
      void refreshSnapshotFromServer();
    }

    const onOnline = () => {
      setOnline(true);
      void syncQueueNow();
    };
    const onOffline = () => setOnline(false);
    const onQueue = () => void reloadLocal();
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    };
  }, [reloadLocal, refreshSnapshotFromServer, syncQueueNow]);

  const effectiveSnapshot = useMemo(
    () => (snapshot ? applyOfflineQueueToSnapshot(snapshot, queue) : null),
    [snapshot, queue],
  );

  const navigateTab = useCallback((next: OfflineTabId) => {
    setTab(next === "more" ? "settings" : next);
    setMenuOpen(false);
    setSearchOpen(false);
    setBellOpen(false);
    if (typeof window !== "undefined") {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }, []);

  const enqueueOp = useCallback(
    async (op: OfflineQueueItem, okText: string): Promise<boolean> => {
      try {
        await enqueueOfflineOp(op);
        await reloadLocal();
        showNotice("ok", okText);
        if (typeof navigator !== "undefined" && navigator.onLine) {
          void syncQueueNow();
        } else {
          void registerBackgroundSync();
        }
        return true;
      } catch (err) {
        showNotice("err", err instanceof Error ? err.message : "Ошибка сохранения операции");
        return false;
      }
    },
    [reloadLocal, showNotice, syncQueueNow],
  );

  const startPaymentFor = useCallback((contractId: string, amountKopecks?: number) => {
    setPresetPayContractId(contractId);
    setPresetPayAmount(amountKopecks ?? null);
    setTab("payment");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openContractWithPrefill = useCallback((prefill: OfflineContractPrefill) => {
    setContractPrefill(prefill);
    setTab("contracts");
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const printContract = useCallback(
    (contract: OfflineContract) => {
      if (!effectiveSnapshot) return;
      const client = effectiveSnapshot.clients.find((c) => c.id === contract.clientId);
      const html = buildOfflineContractPrintHtml({ org: effectiveSnapshot.org, orgName: effectiveSnapshot.orgName, contract, client });
      const win = window.open("", "_blank", "noopener,noreferrer");
      if (!win) {
        showNotice("err", "Разрешите всплывающие окна для печати договора");
        return;
      }
      win.document.write(html);
      win.document.close();
      win.focus();
      setTimeout(() => win.print(), 250);
    },
    [effectiveSnapshot, showNotice],
  );

  const downloadCsv = useCallback(
    (kind: "full" | "clients" | "contracts" | "payments" | "debtors") => {
      if (!effectiveSnapshot) return;
      let csv = "";
      const esc = (v: unknown) => {
        const s = v == null ? "" : String(v);
        return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      if (kind === "full") {
        csv = buildOfflineCsvExport(effectiveSnapshot);
      } else if (kind === "clients") {
        const rows = [["ФИО", "Телефон", "Доп. телефон", "Адрес", "Работа", "Поручитель", "Заметка"].join(";")];
        for (const c of effectiveSnapshot.clients) {
          rows.push([c.fullName, c.phone, c.phone2, c.address, c.workplace, c.guarantor, c.note].map(esc).join(";"));
        }
        csv = rows.join("\r\n");
      } else if (kind === "contracts") {
        const rows = [["№", "Клиент", "Товар", "Статус", "Итого", "Оплачено", "Остаток", "Просрочка"].join(";")];
        for (const c of effectiveSnapshot.contracts) {
          rows.push([c.number, c.clientName, c.productName, c.status, c.totalAmount / 100, c.paidAmount / 100, c.remainingAmount / 100, c.overdueAmount / 100].map(esc).join(";"));
        }
        csv = rows.join("\r\n");
      } else if (kind === "payments") {
        const rows = [["Дата", "Договор", "Клиент", "Сумма", "Касса", "Комментарий"].join(";")];
        for (const p of effectiveSnapshot.recentPayments ?? []) {
          rows.push([p.date, p.contractNumber, p.clientName, p.amount / 100, p.cashboxName, p.note].map(esc).join(";"));
        }
        csv = rows.join("\r\n");
      } else {
        const rows = [["№", "Клиент", "Телефон", "Товар", "Дней просрочки", "Просрочено"].join(";")];
        for (const c of effectiveSnapshot.contracts.filter((x) => x.isOverdue)) {
          rows.push([c.number, c.clientName, c.clientPhone, c.productName, c.daysOverdue, c.overdueAmount / 100].map(esc).join(";"));
        }
        csv = rows.join("\r\n");
      }
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `goraschet-${kind}-${todayLocalIso()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      showNotice("ok", "Файл CSV сформирован и сохранён");
    },
    [effectiveSnapshot, showNotice],
  );

  const visibleNav = useMemo(() => {
    const isOwner = effectiveSnapshot?.permissions?.isOwner ?? false;
    const canFinance = effectiveSnapshot?.permissions?.canSeeFinance ?? false;
    return OFFLINE_NAV.filter((item) => {
      if (item.ownerOnly && !isOwner) return false;
      if (item.financeOnly && !canFinance) return false;
      return true;
    });
  }, [effectiveSnapshot]);

  const navGroups = useMemo(() => [...new Set(visibleNav.map((n) => n.group))], [visibleNav]);

  const overdueCount = useMemo(
    () => (effectiveSnapshot ? effectiveSnapshot.contracts.filter((c) => c.status === "ACTIVE" && c.isOverdue).length : 0),
    [effectiveSnapshot],
  );

  const globalResults = useMemo(() => {
    if (!effectiveSnapshot || !globalQuery.trim()) return { clients: [], contracts: [] };
    const s = globalQuery.trim().toLowerCase();
    return {
      clients: effectiveSnapshot.clients
        .filter((c) => c.fullName.toLowerCase().includes(s) || c.phone.toLowerCase().includes(s))
        .slice(0, 6),
      contracts: effectiveSnapshot.contracts
        .filter(
          (c) =>
            c.clientName.toLowerCase().includes(s) ||
            c.productName.toLowerCase().includes(s) ||
            String(c.number).includes(s),
        )
        .slice(0, 6),
    };
  }, [effectiveSnapshot, globalQuery]);

  if (!pwaChecked) {
    return <div className="min-h-screen bg-[#f3f7f4] dark:bg-[#07150f]" />;
  }

  if (!effectiveSnapshot) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f3f7f4] p-6 text-center dark:bg-[#07150f]">
        <div className="card max-w-md space-y-3 p-6">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-lg font-bold text-white shadow">
            ГС
          </div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-emerald-50">ГораСчёт</h1>
          <p className="text-xs text-slate-500">
            {online
              ? "Загружаем данные кабинета в память устройства..."
              : "Для первого запуска без интернета откройте приложение один раз с подключённой сетью."}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            {online && (
              <button type="button" onClick={() => void refreshSnapshotFromServer()} className="btn px-4 py-2 text-xs">
                {refreshing ? "Загрузка..." : "Загрузить данные"}
              </button>
            )}
            <Link href="/dashboard" className="btn-sec px-4 py-2 text-xs">
              Открыть главную
            </Link>
          </div>
          {!isPwa && (
            <p className="text-[11px] text-slate-400">
              Установите ГораСчёт на экран «Домой», чтобы работать без сети.
            </p>
          )}
        </div>
      </div>
    );
  }

  const ctx: OfflineViewCtx = {
    snapshot: effectiveSnapshot,
    queue,
    online,
    syncing,
    refreshing,
    navigateTab,
    enqueueOp,
    showNotice,
    startPaymentFor,
    openContractWithPrefill,
    triggerSyncNow: syncQueueNow,
    triggerRefreshSnapshot: refreshSnapshotFromServer,
    triggerClearCache: async () => {
      await clearOfflineData();
      setSnapshot(null);
      setQueue([]);
      showNotice("ok", "Локальный кэш очищен");
    },
    printContract,
    downloadCsv,
  };

  const bottomTabCls =
    "relative flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors";

  return (
    <>
      <PwaLockGate />
      <div className="min-h-screen bg-[#f3f7f4] text-slate-900 dark:bg-[#07150f] dark:text-emerald-50">
        {/* Desktop Sidebar matching AppLayout + Nav.tsx */}
        <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-emerald-900/10 bg-white/85 backdrop-blur-xl md:flex dark:border-emerald-300/10 dark:bg-[#0a1a13]/90">
          <div className="flex items-center gap-2.5 border-b border-emerald-900/10 px-4 py-3.5 dark:border-emerald-300/10">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-xs font-extrabold text-white shadow-sm">
              ГС
            </div>
            <div className="min-w-0">
              <div className="truncate text-sm font-bold text-slate-900 dark:text-emerald-50">ГораСчёт</div>
              <div className="truncate text-[11px] text-slate-500">{effectiveSnapshot.orgName}</div>
            </div>
          </div>
          <div className="flex-1 overflow-y-auto px-2.5 py-3">
            <nav className="flex flex-col gap-3.5">
              {navGroups.map((g) => (
                <div key={g}>
                  <div className="px-3 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
                    {g}
                  </div>
                  <div className="flex flex-col gap-0.5">
                    {visibleNav
                      .filter((n) => n.group === g)
                      .map((item) => {
                        const active = tab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigateTab(item.id)}
                            className={`nav-link w-full text-left ${active ? "nav-link-active" : ""}`}
                          >
                            <span className="w-4 text-center opacity-80">{item.icon}</span>
                            <span className="flex-1 truncate">{item.label}</span>
                            {item.id === "debtors" && overdueCount > 0 && (
                              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {overdueCount}
                              </span>
                            )}
                          </button>
                        );
                      })}
                  </div>
                </div>
              ))}
            </nav>
          </div>
        </aside>

        {/* Main Column */}
        <div className="md:pl-60">
          {/* Frosted-Glass Sberbank Header */}
          <header className="no-print sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-emerald-900/10 bg-white/75 px-3 backdrop-blur-xl sm:px-5 dark:border-emerald-300/10 dark:bg-[#0a1a13]/75">
            <button
              type="button"
              onClick={() => navigateTab("dashboard")}
              className="flex items-center gap-2 md:hidden"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 text-xs font-extrabold text-white shadow-sm">
                ГС
              </span>
              <span className="text-sm font-bold text-slate-900 dark:text-emerald-50">ГораСчёт</span>
            </button>

            <div className="hidden text-xs text-slate-500 md:block">
              {effectiveSnapshot.orgName}
              {queue.length > 0 && (
                <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-medium text-amber-800">
                  В очереди: {queue.length}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Monochrome SVG Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setBellOpen((v) => !v)}
                  aria-label="Уведомления"
                  className="relative flex h-9 w-9 items-center justify-center rounded-full border border-emerald-900/10 bg-white/80 text-slate-700 transition hover:bg-emerald-50 dark:border-emerald-300/15 dark:bg-emerald-950/60 dark:text-emerald-100"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                  {(overdueCount > 0 || queue.length > 0) && (
                    <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
                  )}
                </button>
                {bellOpen && (
                  <div className="card absolute right-0 mt-2 w-72 space-y-2 p-3 text-xs shadow-xl">
                    <div className="flex items-center justify-between font-semibold">
                      <span>Уведомления</span>
                      <button type="button" onClick={() => setBellOpen(false)} className="text-slate-400">✕</button>
                    </div>
                    <div className="text-slate-600 dark:text-emerald-100/80">
                      Просроченных договоров: <strong>{overdueCount}</strong>
                    </div>
                    <div className="text-slate-600 dark:text-emerald-100/80">
                      Операций в очереди: <strong>{queue.length}</strong>
                    </div>
                    {overdueCount > 0 && (
                      <button type="button" onClick={() => navigateTab("debtors")} className="btn w-full py-1.5 text-xs">
                        Перейти к должникам
                      </button>
                    )}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSearchOpen((v) => !v)}
                className="flex h-9 items-center gap-1.5 rounded-full border border-emerald-900/10 bg-white/80 px-3 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 dark:border-emerald-300/15 dark:bg-emerald-950/60 dark:text-emerald-100"
              >
                <span>Поиск</span>
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen(true)}
                className="flex h-9 items-center gap-1.5 rounded-full border border-emerald-900/10 bg-white/80 px-3 text-xs font-medium text-slate-700 transition hover:bg-emerald-50 md:hidden dark:border-emerald-300/15 dark:bg-emerald-950/60 dark:text-emerald-100"
              >
                <span>Меню</span>
              </button>

              <div className="hidden md:block">
                <ThemeToggle />
              </div>
            </div>
          </header>

          {/* Global Search Panel */}
          {searchOpen && (
            <div className="no-print border-b border-emerald-900/10 bg-white/95 p-3 backdrop-blur-xl dark:border-emerald-300/10 dark:bg-[#0a1a13]/95">
              <div className="mx-auto max-w-3xl space-y-2">
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <SearchBox value={globalQuery} onChange={setGlobalQuery} placeholder="Быстрый поиск клиентов и договоров..." />
                  </div>
                  <button type="button" onClick={() => setSearchOpen(false)} className="btn-sec px-3 py-2 text-xs">
                    Закрыть
                  </button>
                </div>
                {globalQuery.trim() && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">Клиенты</div>
                      {globalResults.clients.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => navigateTab("clients")}
                          className="block w-full rounded-xl bg-emerald-50/70 px-3 py-1.5 text-left text-xs dark:bg-emerald-950/40"
                        >
                          <div className="font-medium">{c.fullName}</div>
                          <div className="text-slate-500">{c.phone}</div>
                        </button>
                      ))}
                    </div>
                    <div className="space-y-1">
                      <div className="text-[11px] font-semibold text-slate-500">Договоры</div>
                      {globalResults.contracts.map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => startPaymentFor(c.id, c.overdueAmount || c.nextDueAmount)}
                          className="block w-full rounded-xl bg-emerald-50/70 px-3 py-1.5 text-left text-xs dark:bg-emerald-950/40"
                        >
                          <div className="font-medium">№{c.number} · {c.clientName}</div>
                          <div className="text-slate-500">{c.productName} · {formatRub(c.remainingAmount)}</div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Toast Notice */}
          {notice && (
            <div className="no-print mx-auto max-w-5xl px-3 pt-3 sm:px-5">
              <div
                className={`rounded-2xl px-4 py-2.5 text-xs font-medium shadow-sm ${
                  notice.kind === "ok"
                    ? "bg-emerald-600 text-white"
                    : "bg-rose-600 text-white"
                }`}
              >
                {notice.text}
              </div>
            </div>
          )}

          {/* Smooth Animated Tab Content */}
          <main className="mx-auto max-w-5xl px-3 pb-28 pt-4 sm:px-5 md:pb-10">
            <div key={tab} className="offline-tab-enter">
              {tab === "dashboard" && <OfflineDashboardTab ctx={ctx} />}
              {tab === "today" && <OfflineTodayTab ctx={ctx} />}
              {tab === "clients" && <OfflineClientsTab ctx={ctx} />}
              {tab === "contracts" && (
                <OfflineContractsTab
                  ctx={ctx}
                  prefill={contractPrefill}
                  onPrefillConsumed={() => setContractPrefill(null)}
                />
              )}
              {tab === "payment" && (
                <OfflinePaymentsTab
                  ctx={ctx}
                  presetContractId={presetPayContractId}
                  presetAmount={presetPayAmount}
                  onPresetConsumed={() => {
                    setPresetPayContractId(null);
                    setPresetPayAmount(null);
                  }}
                />
              )}
              {tab === "debtors" && <OfflineDebtorsTab ctx={ctx} />}
              {tab === "calculator" && <OfflineCalculatorTab ctx={ctx} />}
              {tab === "profit" && <OfflineProfitTab ctx={ctx} />}
              {tab === "reports" && <OfflineReportsTab ctx={ctx} />}
              {tab === "investors" && <OfflineInvestorsTab ctx={ctx} />}
              {tab === "products" && <OfflineProductsTab ctx={ctx} />}
              {tab === "suppliers" && <OfflineSuppliersTab ctx={ctx} />}
              {tab === "showcase" && <OfflineShowcaseTab ctx={ctx} />}
              {tab === "cashboxes" && <OfflineCashboxesTab ctx={ctx} />}
              {tab === "journal" && <OfflineJournalTab ctx={ctx} />}
              {tab === "staff" && <OfflineStaffTab ctx={ctx} />}
              {tab === "salary" && <OfflineSalaryTab ctx={ctx} />}
              {tab === "applications" && <OfflineApplicationsTab ctx={ctx} />}
              {tab === "reminders" && <OfflineRemindersTab ctx={ctx} />}
              {tab === "blacklist" && <OfflineBlacklistTab ctx={ctx} />}
              {tab === "audit" && <OfflineAuditTab ctx={ctx} />}
              {tab === "export" && <OfflineExportTab ctx={ctx} />}
              {(tab === "settings" || tab === "more") && <OfflineSettingsTab ctx={ctx} />}
              {tab === "developer" && <OfflineDeveloperTab />}
              {tab === "about" && <OfflineAboutTab ctx={ctx} />}
            </div>
          </main>
        </div>

        {/* Mobile Full Menu Drawer (100% Nav.tsx parity) */}
        {menuOpen && (
          <div className="no-print fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs md:hidden" onClick={() => setMenuOpen(false)}>
            <div
              className="flex h-full w-72 flex-col bg-white p-4 shadow-2xl dark:bg-[#0a1a13]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-center justify-between border-b border-emerald-900/10 pb-3 dark:border-emerald-300/10">
                <div>
                  <div className="text-sm font-bold text-slate-900 dark:text-emerald-50">Меню</div>
                  <div className="text-[11px] text-slate-500">{effectiveSnapshot.orgName}</div>
                </div>
                <div className="flex items-center gap-2">
                  <ThemeToggle />
                  <button type="button" onClick={() => setMenuOpen(false)} className="btn-sec px-2.5 py-1 text-xs">
                    ✕
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto space-y-3.5 pr-1">
                {navGroups.map((g) => (
                  <div key={g}>
                    <div className="px-2 pb-1 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
                      {g}
                    </div>
                    <div className="flex flex-col gap-0.5">
                      {visibleNav
                        .filter((n) => n.group === g)
                        .map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => navigateTab(item.id)}
                            className={`nav-link w-full text-left ${tab === item.id ? "nav-link-active" : ""}`}
                          >
                            <span className="w-4 text-center opacity-80">{item.icon}</span>
                            <span className="flex-1 truncate">{item.label}</span>
                            {item.id === "debtors" && overdueCount > 0 && (
                              <span className="rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                {overdueCount}
                              </span>
                            )}
                          </button>
                        ))}
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-3 border-t border-emerald-900/10 pt-2 text-[11px] text-slate-400 dark:border-emerald-300/10">
                Снимок: {formatIsoDateRu(effectiveSnapshot.syncedAt)} · Очередь: {queue.length}
              </div>
            </div>
          </div>
        )}

        {/* Mobile Bottom Navigation Bar — 100% identical to AppLayout */}
        <nav
          aria-label="Нижняя навигация"
          className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-white/60 bg-white/65 px-1 shadow-[0_10px_30px_rgba(13,33,24,0.12)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-emerald-300/15 dark:bg-[#0d1f17]/65"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <button
            type="button"
            aria-current={tab === "dashboard" ? "page" : undefined}
            onClick={() => navigateTab("dashboard")}
            className={`${bottomTabCls} ${tab === "dashboard" ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-emerald-100/60"}`}
          >
            <span className="text-base leading-none">◎</span>
            <span>Главная</span>
          </button>

          <button
            type="button"
            aria-current={tab === "clients" ? "page" : undefined}
            onClick={() => navigateTab("clients")}
            className={`${bottomTabCls} ${tab === "clients" ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-emerald-100/60"}`}
          >
            <UsersIcon className="h-4 w-4" />
            <span>Клиенты</span>
          </button>

          <button
            type="button"
            aria-current={tab === "payment" ? "page" : undefined}
            onClick={() => navigateTab("payment")}
            className={`${bottomTabCls} ${tab === "payment" ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-emerald-100/60"}`}
          >
            <span
              className={`-mt-5 flex h-11 w-11 items-center justify-center rounded-full text-xl font-bold text-white shadow-lg transition ${
                tab === "payment"
                  ? "bg-emerald-700 ring-4 ring-emerald-200 dark:ring-emerald-900"
                  : "bg-gradient-to-br from-emerald-500 to-emerald-700"
              }`}
            >
              +
            </span>
            <span>Оплаты</span>
          </button>

          <button
            type="button"
            aria-current={tab === "contracts" ? "page" : undefined}
            onClick={() => navigateTab("contracts")}
            className={`${bottomTabCls} ${tab === "contracts" ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-emerald-100/60"}`}
          >
            <span className="text-base leading-none">▤</span>
            <span>Договоры</span>
          </button>

          <button
            type="button"
            aria-current={tab === "debtors" ? "page" : undefined}
            onClick={() => navigateTab("debtors")}
            className={`${bottomTabCls} ${tab === "debtors" ? "text-emerald-700 dark:text-emerald-300" : "text-slate-500 dark:text-emerald-100/60"}`}
          >
            <span className="relative text-base leading-none">
              ⚑
              {overdueCount > 0 && (
                <span className="absolute -right-2.5 -top-1 rounded-full bg-rose-500 px-1 text-[9px] font-bold text-white">
                  {overdueCount}
                </span>
              )}
            </span>
            <span>Должники</span>
          </button>
        </nav>
      </div>
    </>
  );
}
