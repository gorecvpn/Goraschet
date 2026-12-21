"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
import { PwaLockGate } from "@/components/pwa/PwaLockGate";
import { NavIcon, UsersIcon } from "@/components/NavIcon";
import { ThemeToggle } from "@/components/ThemeToggle";
import { LogoutButton } from "@/components/LogoutButton";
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
  ROLE_LABELS,
  formatPhoneRu,
  queueItemLabel,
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
  { id: "settings", label: "Настройки", icon: "⚙", group: "Настройки", ownerOnly: true },
  { id: "developer", label: "API", icon: "⌘", group: "Настройки", ownerOnly: true },
  { id: "audit", label: "Журнал действий", icon: "≡", group: "Настройки", ownerOnly: true },
  { id: "export", label: "Выгрузка и импорт", icon: "⇵", group: "Настройки", ownerOnly: true },
  { id: "about", label: "О приложении", icon: "ℹ", group: "Настройки" },
];

type PaletteItem = {
  id: string;
  title: string;
  subtitle?: string;
  kind: "action" | "page" | "client" | "contract";
  icon: string;
  run: () => void;
};

const KIND_LABEL: Record<PaletteItem["kind"], string> = {
  action: "Действия",
  page: "Разделы",
  client: "Клиенты",
  contract: "Договоры",
};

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
  const [activeIdx, setActiveIdx] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);

  // Cross-tab navigation & presets
  const [presetPayContractId, setPresetPayContractId] = useState<string | null>(null);
  const [presetPayAmount, setPresetPayAmount] = useState<number | null>(null);
  const [forceOpenPayForm, setForceOpenPayForm] = useState(false);
  const [contractPrefill, setContractPrefill] = useState<OfflineContractPrefill | null>(null);
  const [targetClientId, setTargetClientId] = useState<string | null>(null);
  const [forceNewClient, setForceNewClient] = useState(false);
  const [targetContractId, setTargetContractId] = useState<string | null>(null);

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
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((v) => !v);
        setMenuOpen(false);
        setBellOpen(false);
      } else if (e.key === "Escape") {
        setSearchOpen(false);
        setMenuOpen(false);
        setBellOpen(false);
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueue);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [reloadLocal, refreshSnapshotFromServer, syncQueueNow]);

  useEffect(() => {
    if (searchOpen) {
      setActiveIdx(0);
      setTimeout(() => searchInputRef.current?.focus(), 30);
    } else {
      setGlobalQuery("");
    }
  }, [searchOpen]);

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
    setForceOpenPayForm(true);
    setTab("payment");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openNewPaymentForm = useCallback(() => {
    setPresetPayContractId(null);
    setPresetPayAmount(null);
    setForceOpenPayForm(true);
    setTab("payment");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openContractWithPrefill = useCallback((prefill: OfflineContractPrefill) => {
    setContractPrefill(prefill);
    setTargetContractId(null);
    setTab("contracts");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openClientDetail = useCallback((clientId: string) => {
    setTargetClientId(clientId);
    setForceNewClient(false);
    setTab("clients");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openNewClientForm = useCallback(() => {
    setTargetClientId(null);
    setForceNewClient(true);
    setTab("clients");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openContractDetail = useCallback((contractId: string) => {
    setTargetContractId(contractId);
    setTab("contracts");
    setMenuOpen(false);
    setSearchOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const printContract = useCallback(
    (contract: OfflineContract) => {
      if (!effectiveSnapshot) return;
      const client = effectiveSnapshot.clients.find((c) => c.id === contract.clientId);
      const html = buildOfflineContractPrintHtml({
        org: effectiveSnapshot.org,
        orgName: effectiveSnapshot.orgName,
        contract,
        client,
      });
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
          rows.push(
            [c.number, c.clientName, c.productName, c.status, c.totalAmount / 100, c.paidAmount / 100, c.remainingAmount / 100, c.overdueAmount / 100]
              .map(esc)
              .join(";"),
          );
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
      const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8;" });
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

  const dueTodayCount = useMemo(() => {
    if (!effectiveSnapshot) return 0;
    const today = todayLocalIso();
    return effectiveSnapshot.contracts.filter(
      (c) =>
        c.status === "ACTIVE" &&
        (c.nextDueDate === today || (c.schedule ?? []).some((s) => s.dueDate === today && s.paidAmount < s.amount)),
    ).length;
  }, [effectiveSnapshot]);

  const bellCount = queue.length + overdueCount + dueTodayCount;

  // Command Palette items matching CommandPalette.tsx
  const paletteItems = useMemo<PaletteItem[]>(() => {
    if (!effectiveSnapshot) return [];
    const prefix = effectiveSnapshot.org?.contractPrefix ?? "Д-";
    const actions: PaletteItem[] = [
      {
        id: "act-contract",
        title: "+ Новый договор",
        subtitle: "Оформить рассрочку Мурабаха",
        kind: "action",
        icon: "▤",
        run: () => openContractWithPrefill({}),
      },
      {
        id: "act-client",
        title: "+ Новый клиент",
        subtitle: "Добавить карточку клиента",
        kind: "action",
        icon: "☺",
        run: () => openNewClientForm(),
      },
      {
        id: "act-payment",
        title: "+ Принять оплату",
        subtitle: "Внести платёж по договору",
        kind: "action",
        icon: "₽",
        run: () => openNewPaymentForm(),
      },
      {
        id: "act-calc",
        title: "Калькулятор рассрочки",
        subtitle: "Быстрый расчёт графика",
        kind: "action",
        icon: "∑",
        run: () => navigateTab("calculator"),
      },
    ];

    const pages: PaletteItem[] = visibleNav.map((n) => ({
      id: "page-" + n.id,
      title: n.label,
      subtitle: n.group,
      kind: "page",
      icon: n.icon,
      run: () => navigateTab(n.id),
    }));

    const q = globalQuery.trim().toLowerCase();
    if (!q) return [...actions, ...pages.slice(0, 6)];

    const matchedClients: PaletteItem[] = effectiveSnapshot.clients
      .filter((c) => c.fullName.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q))
      .slice(0, 6)
      .map((c) => ({
        id: "cl-" + c.id,
        title: c.fullName,
        subtitle: formatPhoneRu(c.phone),
        kind: "client",
        icon: "☺",
        run: () => openClientDetail(c.id),
      }));

    const matchedContracts: PaletteItem[] = effectiveSnapshot.contracts
      .filter(
        (c) =>
          c.clientName.toLowerCase().includes(q) ||
          c.productName.toLowerCase().includes(q) ||
          (`${prefix}${c.number}`).toLowerCase().includes(q) ||
          String(c.number).includes(q),
      )
      .slice(0, 6)
      .map((c) => ({
        id: "co-" + c.id,
        title: `${prefix}${c.number} · ${c.clientName}`,
        subtitle: `${c.productName} · ост. ${formatRub(c.remainingAmount)}`,
        kind: "contract",
        icon: "▤",
        run: () => openContractDetail(c.id),
      }));

    const matchedLocal = [...actions, ...pages].filter(
      (it) => it.title.toLowerCase().includes(q) || (it.subtitle ?? "").toLowerCase().includes(q),
    );
    return [...matchedClients, ...matchedContracts, ...matchedLocal];
  }, [
    effectiveSnapshot,
    visibleNav,
    globalQuery,
    navigateTab,
    openClientDetail,
    openContractDetail,
    openContractWithPrefill,
    openNewClientForm,
    openNewPaymentForm,
  ]);

  if (!pwaChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f7f4] dark:bg-[#07150f]">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
      </div>
    );
  }

  if (!effectiveSnapshot) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f3f7f4] p-6 text-center dark:bg-[#07150f]">
        <div className="card max-w-md space-y-3 p-6">
          <img src="/icon.svg" alt="" className="mx-auto h-12 w-12 rounded-2xl shadow" />
          <h1 className="text-lg font-bold text-[#0d2118] dark:text-white">ГораСчёт</h1>
          <p className="muted text-xs">
            {online
              ? "Загружаем данные кабинета в память устройства..."
              : "Для первого запуска без интернета откройте приложение один раз с подключённой сетью."}
          </p>
          <div className="flex justify-center gap-2 pt-2">
            {online && (
              <button type="button" onClick={() => void refreshSnapshotFromServer()} className="btn rounded-full px-4 py-2 text-xs">
                {refreshing ? "Загрузка..." : "Загрузить данные"}
              </button>
            )}
            <Link href="/dashboard" className="btn-sec rounded-full px-4 py-2 text-xs">
              Открыть главную
            </Link>
          </div>
          {!isPwa && (
            <p className="muted text-[11px]">
              Установите ГораСчёт на экран «Домой», чтобы работать без сети.
            </p>
          )}
        </div>
      </div>
    );
  }

  const userName = effectiveSnapshot.user?.name || effectiveSnapshot.org?.signerName || "Владелец";
  const userRoleLabel =
    ROLE_LABELS[effectiveSnapshot.user?.role ?? (effectiveSnapshot.permissions?.isOwner ? "OWNER" : "MANAGER")] ??
    "Сотрудник";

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
    openClientDetail,
    openContractDetail,
    openNewClientForm,
    openNewPaymentForm,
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

  const userBox = (
    <div className="border-t border-[#0f2d1e]/[0.07] p-3.5 text-xs dark:border-emerald-400/10">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg, #21a038 0%, #12b5a6 100%)" }}
        >
          {userName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-[#0f241b] dark:text-white">{userName}</div>
          <div className="muted truncate">
            {userRoleLabel} · {effectiveSnapshot.orgName}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <ThemeToggle />
        <LogoutButton />
      </div>
    </div>
  );

  const renderNavLinks = () => (
    <nav className="flex flex-col gap-3.5">
      {navGroups.map((g) => (
        <div key={g}>
          <div className="px-3.5 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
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
                    aria-current={active ? "page" : undefined}
                    className={"nav-link w-full text-left " + (active ? "nav-link-active" : "")}
                  >
                    <span
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300"
                      aria-hidden
                    >
                      <NavIcon icon={item.icon} className="h-[18px] w-[18px]" />
                    </span>
                    <span className="truncate">{item.label}</span>
                    {item.id === "debtors" && overdueCount > 0 && (
                      <span className="ml-auto rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white shadow-sm">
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
  );

  const renderBellButton = () => (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setBellOpen((v) => !v);
          setMenuOpen(false);
        }}
        aria-label="Уведомления"
        className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[#0f2d1e]/[0.08] bg-white/85 text-[#0d2118] transition hover:bg-[#ecfdf3] dark:border-emerald-400/15 dark:bg-[#12261e]/85 dark:text-emerald-100"
      >
        <svg viewBox="0 0 24 24" className="h-[18px] w-[18px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {bellCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[#19b965] px-1 text-[10px] font-bold text-white shadow-sm">
            {bellCount > 99 ? "99+" : bellCount}
          </span>
        )}
      </button>

      {bellOpen && (
        <div className="absolute right-0 top-11 z-50 w-80 overflow-hidden rounded-[22px] border border-[#0f2d1e]/[0.1] bg-white shadow-2xl dark:border-emerald-400/20 dark:bg-[#121f1a]">
          <div className="flex items-center justify-between border-b border-[#0f2d1e]/[0.08] px-4 py-3 dark:border-emerald-400/12">
            <span className="text-sm font-bold text-[#0d2118] dark:text-white">Уведомления</span>
            <span className="muted text-xs">{online ? "Онлайн" : "Офлайн"}</span>
          </div>
          <div className="max-h-72 divide-y divide-[#0f2d1e]/[0.06] overflow-y-auto dark:divide-emerald-400/10">
            {queue.length > 0 && (
              <div className="px-4 py-3 text-xs">
                <div className="flex items-center justify-between font-semibold text-amber-700 dark:text-amber-300">
                  <span>Ожидают отправки: {queue.length}</span>
                  {online && (
                    <button
                      type="button"
                      onClick={() => void syncQueueNow()}
                      className="text-[#148f47] underline"
                    >
                      {syncing ? "Отправка..." : "Отправить"}
                    </button>
                  )}
                </div>
                <ul className="mt-1.5 space-y-1 text-[11px] text-slate-600 dark:text-emerald-100/75">
                  {queue.slice(0, 4).map((qItem) => (
                    <li key={qItem.opId} className="truncate">
                      • {queueItemLabel(qItem)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {overdueCount > 0 && (
              <button
                type="button"
                onClick={() => navigateTab("debtors")}
                className="block w-full px-4 py-3 text-left text-xs hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/40"
              >
                <div className="font-semibold text-rose-600 dark:text-rose-400">
                  Просроченных договоров: {overdueCount}
                </div>
                <div className="muted mt-0.5">Открыть раздел «Должники» →</div>
              </button>
            )}
            {dueTodayCount > 0 && (
              <button
                type="button"
                onClick={() => navigateTab("today")}
                className="block w-full px-4 py-3 text-left text-xs hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/40"
              >
                <div className="font-semibold text-[#148f47] dark:text-emerald-300">
                  Платежи сегодня: {dueTodayCount}
                </div>
                <div className="muted mt-0.5">Открыть раздел «Входящие» →</div>
              </button>
            )}
            {bellCount === 0 && (
              <div className="muted px-4 py-6 text-center text-xs">Новых уведомлений нет</div>
            )}
          </div>
        </div>
      )}
    </div>
  );

  const bottomTabCls =
    "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium whitespace-nowrap text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  return (
    <>
      <PwaLockGate />

      {/* Command Palette Modal matching CommandPalette.tsx */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-[#06160f]/45 px-3 pt-[10vh] backdrop-blur-[2px] dark:bg-black/65"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSearchOpen(false);
          }}
        >
          <div className="w-full max-w-xl overflow-hidden rounded-[24px] border border-[#0f2d1e]/[0.1] bg-white shadow-2xl dark:border-emerald-400/20 dark:bg-[#121f1a]">
            <div className="flex items-center gap-2.5 border-b border-[#0f2d1e]/[0.08] px-4 py-3 dark:border-emerald-400/12">
              <span className="text-base text-[#148f47] dark:text-emerald-300" aria-hidden>
                ⌕
              </span>
              <input
                ref={searchInputRef}
                type="text"
                value={globalQuery}
                onChange={(e) => {
                  setGlobalQuery(e.target.value);
                  setActiveIdx(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIdx((i) => (paletteItems.length ? (i + 1) % paletteItems.length : 0));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIdx((i) => (paletteItems.length ? (i - 1 + paletteItems.length) % paletteItems.length : 0));
                  } else if (e.key === "Enter" && paletteItems[activeIdx]) {
                    e.preventDefault();
                    paletteItems[activeIdx].run();
                  }
                }}
                placeholder="Поиск клиентов, договоров, разделов и действий…"
                className="w-full bg-transparent text-sm text-[#0d2118] placeholder-[#6b8577] focus:outline-none dark:text-white dark:placeholder-emerald-200/45"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded-lg border border-[#0f2d1e]/[0.1] px-2 py-0.5 text-[11px] font-medium text-[#5a7568] hover:bg-slate-100 dark:border-emerald-400/15 dark:text-emerald-200/70 dark:hover:bg-emerald-950/50"
              >
                Esc
              </button>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-2">
              {paletteItems.length === 0 ? (
                <div className="muted px-3 py-6 text-center text-sm">Ничего не найдено</div>
              ) : (
                <ul className="space-y-0.5">
                  {paletteItems.map((it, idx) => {
                    const active = idx === activeIdx;
                    return (
                      <li key={it.id}>
                        <button
                          type="button"
                          onClick={it.run}
                          onMouseEnter={() => setActiveIdx(idx)}
                          className={
                            "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition " +
                            (active
                              ? "bg-[#ecfdf3] text-[#0d2118] dark:bg-emerald-900/45 dark:text-white"
                              : "text-[#0d2118] hover:bg-[#f5fbf7] dark:text-emerald-50 dark:hover:bg-emerald-950/40")
                          }
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-xs text-[#148f47] dark:bg-emerald-400/15 dark:text-emerald-300">
                              <NavIcon icon={it.icon} className="h-[18px] w-[18px]" />
                            </span>
                            <div className="min-w-0">
                              <div className="truncate font-semibold">{it.title}</div>
                              {it.subtitle && <div className="muted truncate text-xs">{it.subtitle}</div>}
                            </div>
                          </div>
                          <span className="shrink-0 rounded-full bg-[#0f2d1e]/[0.05] px-2 py-0.5 text-[10px] font-semibold text-[#5a7568] dark:bg-emerald-400/10 dark:text-emerald-200/70">
                            {KIND_LABEL[it.kind]}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-[#0f2d1e]/[0.06] px-4 py-2 text-[11px] text-[#6b8577] dark:border-emerald-400/10 dark:text-emerald-200/45">
              <span>↑↓ выбор · Enter открыть · Esc закрыть</span>
              <span>Ctrl+K / ⌘K</span>
            </div>
          </div>
        </div>
      )}

      <div className="min-h-screen flex flex-col">
        <div className="flex-1 md:flex">
          {/* Desktop Sidebar matching AppLayout */}
          <aside className="no-print hidden w-72 shrink-0 p-3 md:sticky md:top-0 md:flex md:h-screen">
            <div className="flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[#0f2d1e]/[0.06] bg-white/88 shadow-[0_10px_36px_rgba(15,45,30,0.06)] backdrop-blur-xl dark:border-emerald-400/12 dark:bg-[#121f1a]/90">
              <div className="flex items-center justify-between gap-2 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => navigateTab("dashboard")}
                  className="group flex items-center gap-2.5 font-bold tracking-tight text-[#0d2118] dark:text-white"
                >
                  <img
                    src="/icon.svg"
                    alt=""
                    className="h-8 w-8 rounded-xl transition-transform duration-300 group-hover:scale-105"
                  />
                  <span className="text-[18px] leading-none">ГораСчёт</span>
                </button>
                {renderBellButton()}
              </div>

              <button
                type="button"
                onClick={() => setSearchOpen(true)}
                className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4fbf7] px-3.5 py-2 text-xs font-medium text-[#4a6658] transition hover:border-emerald-300 hover:bg-[#ecfdf3] dark:border-emerald-400/15 dark:bg-emerald-950/35 dark:text-emerald-200/75 dark:hover:bg-emerald-950/60"
              >
                <span className="flex items-center gap-2 truncate">
                  <span aria-hidden>⌕</span>
                  <span>Поиск…</span>
                </span>
                <kbd className="rounded-md border border-[#0f2d1e]/[0.1] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#5a7568] dark:border-emerald-400/15 dark:bg-[#0d1914] dark:text-emerald-200/60">
                  ⌘K
                </kbd>
              </button>

              <div className="flex-1 overflow-y-auto px-2.5 pb-4">{renderNavLinks()}</div>
              {userBox}
            </div>
          </aside>

          {/* Main Column */}
          <div className="min-w-0 flex-1">
            {/* Floating Frosted-Glass Mobile Header matching MobileMenu.tsx */}
            <header
              className="no-print sticky top-0 z-40 px-3 pt-2.5 md:hidden"
              style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
            >
              <div className="relative">
                {menuOpen && (
                  <div
                    aria-hidden
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 -z-10 bg-[#06160f]/35 backdrop-blur-[2px] animate-fade dark:bg-black/55"
                  />
                )}
                <div className="relative overflow-hidden rounded-[22px] border border-white/65 bg-white/75 shadow-[0_6px_24px_rgba(15,45,30,0.08)] backdrop-blur-xl backdrop-saturate-150 dark:border-emerald-300/15 dark:bg-[#0d1f17]/75 dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => navigateTab("dashboard")}
                      className="flex items-center gap-2 font-bold tracking-tight text-[#0d2118] dark:text-white"
                    >
                      <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg" />
                      <span>ГораСчёт</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      {renderBellButton()}
                      <button
                        type="button"
                        onClick={() => {
                          setSearchOpen(true);
                          setMenuOpen(false);
                          setBellOpen(false);
                        }}
                        aria-label="Быстрый поиск"
                        className="btn-sec btn-sm rounded-full px-3 text-xs"
                      >
                        ⌕ Поиск
                      </button>
                      <button
                        type="button"
                        aria-expanded={menuOpen}
                        onClick={() => {
                          setMenuOpen((v) => !v);
                          setBellOpen(false);
                        }}
                        className="btn-sec btn-sm rounded-full px-3.5"
                      >
                        {menuOpen ? "Закрыть" : "Меню"}
                      </button>
                    </div>
                  </div>
                  {menuOpen && (
                    <div className="max-h-[calc(100dvh-11rem)] overflow-y-auto overscroll-contain border-t border-[#0f2d1e]/[0.06] bg-white/40 px-2.5 pb-2 pt-2.5 backdrop-blur-2xl backdrop-saturate-150 animate-enter dark:border-emerald-400/10 dark:bg-[#0d1f17]/30">
                      {renderNavLinks()}
                      {userBox}
                    </div>
                  )}
                </div>
              </div>
            </header>

            <main className="mx-auto max-w-6xl p-4 pb-28 sm:p-6 md:pb-10">
              {/* Compact offline / sync banner only when offline or pending */}
              {(!online || queue.length > 0) && (
                <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200/80 bg-amber-50/90 px-3.5 py-2 text-xs text-amber-900 dark:border-amber-500/25 dark:bg-amber-950/40 dark:text-amber-200">
                  <span>
                    {!online
                      ? "Офлайн-режим — все изменения сохраняются на устройстве"
                      : `В очереди на отправку: ${queue.length}`}
                  </span>
                  {online && queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void syncQueueNow()}
                      disabled={syncing}
                      className="rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white"
                    >
                      {syncing ? "Отправка..." : "Синхронизировать"}
                    </button>
                  )}
                </div>
              )}

              {/* Toast notice */}
              {notice && (
                <div
                  className={
                    "mb-4 rounded-2xl border px-4 py-2.5 text-sm font-medium " +
                    (notice.kind === "ok"
                      ? "border-emerald-200 bg-[#ecfdf3] text-[#116b35] dark:border-emerald-800/60 dark:bg-emerald-950/60 dark:text-emerald-300"
                      : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800/60 dark:bg-rose-950/60 dark:text-rose-300")
                  }
                >
                  {notice.text}
                </div>
              )}

              {tab === "dashboard" && <OfflineDashboardTab ctx={ctx} />}
              {tab === "today" && <OfflineTodayTab ctx={ctx} />}
              {tab === "clients" && (
                <OfflineClientsTab
                  ctx={ctx}
                  initialClientId={targetClientId}
                  initialCreate={forceNewClient}
                  onClearInitial={() => {
                    setTargetClientId(null);
                    setForceNewClient(false);
                  }}
                />
              )}
              {tab === "contracts" && (
                <OfflineContractsTab
                  ctx={ctx}
                  prefill={contractPrefill}
                  onPrefillConsumed={() => setContractPrefill(null)}
                  initialContractId={targetContractId}
                  onClearInitial={() => setTargetContractId(null)}
                />
              )}
              {tab === "payment" && (
                <OfflinePaymentsTab
                  ctx={ctx}
                  preselectedContractId={presetPayContractId}
                  preselectedAmount={presetPayAmount}
                  forceOpenForm={forceOpenPayForm}
                  onPreselectConsumed={() => {
                    setPresetPayContractId(null);
                    setPresetPayAmount(null);
                    setForceOpenPayForm(false);
                  }}
                />
              )}
              {tab === "debtors" && <OfflineDebtorsTab ctx={ctx} />}
              {tab === "calculator" && <OfflineCalculatorTab ctx={ctx} />}
              {tab === "reports" && <OfflineReportsTab ctx={ctx} />}
              {tab === "profit" && <OfflineProfitTab ctx={ctx} />}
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
              {tab === "settings" && <OfflineSettingsTab ctx={ctx} />}
              {tab === "developer" && <OfflineDeveloperTab />}
              {tab === "audit" && <OfflineAuditTab ctx={ctx} />}
              {tab === "export" && <OfflineExportTab ctx={ctx} />}
              {tab === "about" && <OfflineAboutTab ctx={ctx} />}
            </main>

            {/* Floating Mobile Bottom Navigation matching AppLayout */}
            <nav
              className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-white/60 bg-white/65 px-1 shadow-[0_10px_30px_rgba(13,33,24,0.12)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-emerald-300/15 dark:bg-[#0d1f17]/65"
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
              <button
                type="button"
                aria-current={tab === "dashboard" ? "page" : undefined}
                onClick={() => navigateTab("dashboard")}
                className={bottomTabCls}
              >
                <span className="text-[18px] leading-none">◎︎</span>
                <span>Главная</span>
              </button>

              <button
                type="button"
                aria-current={tab === "clients" ? "page" : undefined}
                onClick={() => navigateTab("clients")}
                className={bottomTabCls}
              >
                <span className="flex h-[18px] items-center leading-none">
                  <UsersIcon className="h-[20px] w-[20px]" />
                </span>
                <span>Клиенты</span>
              </button>

              <button
                type="button"
                aria-current={tab === "payment" ? "page" : undefined}
                onClick={() => navigateTab("payment")}
                className="-mt-5 flex flex-col items-center"
              >
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-[0_8px_20px_rgba(25,185,101,0.45)] transition active:scale-90"
                  style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
                >
                  +
                </span>
                <span className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-[#567164] dark:text-emerald-100/65">
                  Оплаты
                </span>
              </button>

              <button
                type="button"
                aria-current={tab === "contracts" ? "page" : undefined}
                onClick={() => navigateTab("contracts")}
                className={bottomTabCls}
              >
                <span className="text-[18px] leading-none">▤︎</span>
                <span>Договоры</span>
              </button>

              <button
                type="button"
                aria-current={tab === "debtors" ? "page" : undefined}
                onClick={() => navigateTab("debtors")}
                className={bottomTabCls}
              >
                <span className="relative text-[18px] leading-none">
                  ⚑︎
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
        </div>
      </div>
    </>
  );
}
