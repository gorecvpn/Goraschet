"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Role } from "@prisma/client";
import { AppNavigationProvider } from "@/components/AppNavigationContext";
import { CommandPalette, SearchTriggerButton, type SearchHit } from "@/components/CommandPalette";
import { NotificationBell } from "@/components/NotificationBell";
import { buildOfflineNotifications } from "@/lib/offlineNotifications";
import type { NavItem } from "@/components/Nav";
import Link from "next/link";
import { HAPTIC_ERROR, HAPTIC_PRIMARY, HAPTIC_SUCCESS, HAPTIC_TAP, playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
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
  resetOfflineOpToPending,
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

export default function OfflinePage() {
  const [pwaChecked, setPwaChecked] = useState(false);
  const [localLoaded, setLocalLoaded] = useState(false);
  const [isPwa, setIsPwa] = useState(false);
  const [online, setOnline] = useState(true);
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [queue, setQueue] = useState<OfflineQueueItem[]>([]);
  const [tab, setTab] = useState<OfflineTabId>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Cross-tab navigation & presets
  const [presetPayContractId, setPresetPayContractId] = useState<string | null>(null);
  const [presetPayAmount, setPresetPayAmount] = useState<number | null>(null);
  const [forceOpenPayForm, setForceOpenPayForm] = useState(false);
  const [paymentsListTick, setPaymentsListTick] = useState(0);
  const [paymentsView, setPaymentsView] = useState<"table" | "calendar">("table");
  const [paymentsCalMonth, setPaymentsCalMonth] = useState<string | undefined>(undefined);
  const [debtorsInitialTab, setDebtorsInitialTab] = useState<string>("all");
  const [contractPrefill, setContractPrefill] = useState<OfflineContractPrefill | null>(null);
  const [targetClientId, setTargetClientId] = useState<string | null>(null);
  const [forceNewClient, setForceNewClient] = useState(false);
  const [targetContractId, setTargetContractId] = useState<string | null>(null);
  const [targetPaymentReceiptId, setTargetPaymentReceiptId] = useState<string | null>(null);

  const showNotice = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    if (kind === "ok") {
      triggerHaptic(HAPTIC_SUCCESS);
      playSuccessSound();
    } else {
      triggerHaptic(HAPTIC_ERROR);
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
    } finally {
      setLocalLoaded(true);
    }
  }, []);

  const refreshSnapshotFromServer = useCallback(async (force = false) => {
    if (!force && typeof navigator !== "undefined" && !navigator.onLine) return;
    setRefreshing(true);
    try {
      const res = await fetchWithTimeout(
        "/api/offline/snapshot",
        { credentials: "same-origin", cache: "no-store" },
        10000,
      );
      if (res.ok) {
        const data = (await res.json()) as OfflineSnapshot;
        await saveOfflineSnapshot(data);
        setSnapshot(data);
        setOnline(true);
      }
    } catch {
      // ignore offline
    } finally {
      setRefreshing(false);
    }
  }, []);

  const syncQueueNow = useCallback(
    async (manual = false) => {
      setSyncing(true);
      try {
        const lockResult = await withCrossTabSyncLock(async () => {
          const cur = await listOfflineQueue();
          const toSync = manual ? cur : cur.filter((x) => x.status === "pending");
          if (toSync.length === 0) {
            if (manual) showNotice("ok", "Очередь синхронизации пуста");
            return "empty";
          }
          // При ручной синхронизации повторно пробуем и операции со статусом error
          if (manual) {
            for (const item of toSync) {
              if (item.status === "error") {
                await resetOfflineOpToPending(item.opId);
              }
            }
          }
          const cleanOps = toSync.map((op) => ({
            opId: op.opId,
            type: op.type,
            createdAt: op.createdAt,
            payload: op.payload,
          }));
          const res = await fetchWithTimeout(
            "/api/offline/sync",
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              cache: "no-store",
              body: JSON.stringify({ ops: cleanOps }),
            },
            manual ? 15000 : 8000,
          );
          if (!res.ok) {
            if (res.status === 401) {
              showNotice("err", "Сессия истекла — войдите в аккаунт заново для синхронизации");
              return "error";
            }
            let errText = `Ошибка сервера (HTTP ${res.status})`;
            try {
              const errJson = (await res.json()) as { error?: string };
              if (errJson?.error) errText = errJson.error;
            } catch {
              // ignore non-json error body
            }
            if (manual) showNotice("err", `Не удалось синхронизировать: ${errText}`);
            return "error";
          }

          setOnline(true);
          const json = (await res.json()) as { results?: OfflineSyncResultItem[] };
          if (!Array.isArray(json.results)) {
            if (manual) showNotice("err", "Сервер вернул некорректный ответ при синхронизации");
            return "error";
          }

          const summary = reconcileSyncResults(cur, json.results);
          if (summary.removedOpIds.length > 0) await removeOfflineOps(summary.removedOpIds);
          for (const item of summary.remainingQueue) {
            if (item.status === "error" && item.error) {
              await markOfflineOpError(item.opId, item.error);
            }
          }
          await reloadLocal();
          const syncedCount = summary.appliedCount + summary.duplicateCount;
          if (syncedCount > 0) {
            await refreshSnapshotFromServer(true);
          }

          if (summary.errorCount > 0) {
            const firstErr =
              summary.remainingQueue.find((x) => x.status === "error" && x.error)?.error ||
              "Ошибка синхронизации";
            showNotice(
              "err",
              syncedCount > 0
                ? `Синхронизировано: ${syncedCount}, с ошибкой: ${summary.errorCount} (${firstErr})`
                : `Ошибка синхронизации: ${firstErr}`,
            );
          } else if (syncedCount > 0) {
            showNotice("ok", syncedCount === 1 ? "Синхронизировано" : `Синхронизировано операций: ${syncedCount}`);
          } else if (manual) {
            showNotice("ok", "Синхронизировано");
          }
          return "done";
        });

        if (lockResult === null && manual) {
          showNotice("err", "Синхронизация уже выполняется — подождите секунду");
        }
      } catch (err) {
        if (manual) {
          const isAbort = err instanceof Error && err.name === "AbortError";
          showNotice(
            "err",
            isAbort
              ? "Превышено время ожидания сервера — повторите попытку"
              : "Нет связи с сервером — проверьте подключение и повторите",
          );
        }
      } finally {
        setSyncing(false);
      }
    },
    [reloadLocal, refreshSnapshotFromServer, showNotice],
  );

  useEffect(() => {
    setIsPwa(isInstalledPwa());
    setPwaChecked(true);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    const requested = typeof window !== "undefined" ? parseOfflineTabParam(window.location.search) : null;
    if (requested) setTab(requested === "more" ? "settings" : requested);
    void reloadLocal().then(() => {
      void syncQueueNow(false);
    });
    void refreshSnapshotFromServer(false);

    const onOnline = () => {
      setOnline(true);
      void syncQueueNow(false);
    };
    const onOffline = () => setOnline(false);
    const onQueue = () => void reloadLocal();
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void reloadLocal();
        void syncQueueNow(false);
      }
    };
    const onFocusOrPageShow = () => {
      void reloadLocal();
      void syncQueueNow(false);
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "GORASCHET_SYNC_NOW") {
        void syncQueueNow(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueue);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("focus", onFocusOrPageShow);
    window.addEventListener("pageshow", onFocusOrPageShow);
    document.addEventListener("visibilitychange", onVisibility);
    if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueue);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("focus", onFocusOrPageShow);
      window.removeEventListener("pageshow", onFocusOrPageShow);
      document.removeEventListener("visibilitychange", onVisibility);
      if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [reloadLocal, refreshSnapshotFromServer, syncQueueNow]);

  // Глобальная лёгкая вибрация при нажатии на кнопки/вкладки/ссылки (как в PwaNativeFeel в онлайне).
  useEffect(() => {
    const onInteractiveClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest("button, a, [role='button']");
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      const isPrimary = interactive.matches('button[type="submit"], .btn');
      triggerHaptic(isPrimary ? HAPTIC_PRIMARY : HAPTIC_TAP);
    };
    document.addEventListener("click", onInteractiveClick, { passive: true });
    return () => document.removeEventListener("click", onInteractiveClick);
  }, []);

  // Авто-синхронизация каждые 5 секунд, пока в очереди есть операции и приложение открыто.
  // Не полагаемся на navigator.onLine (на Android в авиарежиме + Wi-Fi он часто зависает в false).
  useEffect(() => {
    if (queue.length === 0) return;
    const hasPending = queue.some((q) => q.status === "pending");
    if (!hasPending) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void syncQueueNow(false);
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [queue, syncQueueNow]);

  const effectiveSnapshot = useMemo(
    () => (snapshot ? applyOfflineQueueToSnapshot(snapshot, queue) : null),
    [snapshot, queue],
  );

  const navigateTab = useCallback((next: OfflineTabId) => {
    setTargetPaymentReceiptId(null);
    if (next === "payment") { setForceOpenPayForm(false); setPresetPayContractId(null); setPaymentsListTick((t) => t + 1); }
    setTab(next === "more" ? "settings" : next);
    setMenuOpen(false);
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
    setTargetPaymentReceiptId(null);
    setPresetPayContractId(contractId);
    setPresetPayAmount(amountKopecks ?? null);
    setForceOpenPayForm(true);
    setTab("payment");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openNewPaymentForm = useCallback(() => {
    setTargetPaymentReceiptId(null);
    setPresetPayContractId(null);
    setPresetPayAmount(null);
    setForceOpenPayForm(true);
    setTab("payment");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openPaymentReceipt = useCallback((paymentId: string) => {
    setForceOpenPayForm(false);
    setPresetPayContractId(null);
    setPresetPayAmount(null);
    setTargetPaymentReceiptId(paymentId);
    setTab("payment");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openContractWithPrefill = useCallback((prefill: OfflineContractPrefill) => {
    setContractPrefill(prefill);
    setTargetContractId(null);
    setTab("contracts");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openClientDetail = useCallback((clientId: string) => {
    setTargetClientId(clientId);
    setForceNewClient(false);
    setTab("clients");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openNewClientForm = useCallback(() => {
    setTargetClientId(null);
    setForceNewClient(true);
    setTab("clients");
    setMenuOpen(false);
    if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  const openContractDetail = useCallback((contractId: string) => {
    setTargetContractId(contractId);
    setTab("contracts");
    setMenuOpen(false);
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

  const offlineNotifications = useMemo(
    () => (effectiveSnapshot ? buildOfflineNotifications(effectiveSnapshot) : null),
    [effectiveSnapshot],
  );

  const queueErrorCount = useMemo(
    () => queue.filter((q) => q.status === "error").length,
    [queue],
  );

  const handleBellOpenChange = useCallback((isOpen: boolean) => {
    if (isOpen) setMenuOpen(false);
  }, []);

  // Command Palette items matching CommandPalette.tsx
  const offlineSearch = useCallback(
    (rawQuery: string): SearchHit[] => {
      if (!effectiveSnapshot) return [];
      const q = rawQuery.trim().toLowerCase();
      if (!q) return [];
      const prefix = effectiveSnapshot.org?.contractPrefix ?? "№";
      const matchedClients: SearchHit[] = effectiveSnapshot.clients
        .filter((c) => c.fullName.toLowerCase().includes(q) || c.phone.toLowerCase().includes(q))
        .slice(0, 6)
        .map((c) => ({
          id: "cl-" + c.id,
          title: c.fullName,
          subtitle: formatPhoneRu(c.phone),
          href: "/clients/" + c.id,
          kind: "client",
          icon: "☺",
        }));
      const matchedContracts: SearchHit[] = effectiveSnapshot.contracts
        .filter(
          (c) =>
            c.clientName.toLowerCase().includes(q) ||
            c.productName.toLowerCase().includes(q) ||
            (prefix + c.number).toLowerCase().includes(q) ||
            String(c.number).includes(q),
        )
        .slice(0, 6)
        .map((c) => ({
          id: "co-" + c.id,
          title: prefix + c.number + " · " + c.clientName,
          subtitle: c.productName + " · ост. " + formatRub(c.remainingAmount),
          href: "/contracts/" + c.id,
          kind: "contract",
          icon: "▤",
        }));
      const matchedInvestors: SearchHit[] = (effectiveSnapshot.investors ?? [])
        .filter((inv) => inv.name.toLowerCase().includes(q))
        .slice(0, 4)
        .map((inv) => ({
          id: "inv-" + inv.id,
          title: inv.name,
          subtitle: "Инвестор",
          href: "/investors",
          kind: "investor",
          icon: "◇",
        }));
      return [...matchedClients, ...matchedContracts, ...matchedInvestors];
    },
    [effectiveSnapshot],
  );

  const navItemsForPalette = useMemo<NavItem[]>(
    () =>
      visibleNav.map((n) => ({
        href: n.id === "payment" ? "/payments" : "/" + n.id,
        label: n.label,
        icon: n.icon,
        group: n.group,
      })),
    [visibleNav],
  );

  const handleAppNavigate = useCallback(
    (rawHref: string) => {
      try {
        const url = new URL(rawHref, "https://goraschet.local");
        const path = url.pathname.replace(/\/+$/, "") || "/dashboard";
        const sp = url.searchParams;

        setMenuOpen(false);
    
        if (path === "/" || path === "/dashboard") {
          setTargetClientId(null);
          setTargetContractId(null);
          navigateTab("dashboard");
          return;
        }
        if (path === "/clients") {
          setTargetClientId(null);
          setForceNewClient(false);
          navigateTab("clients");
          return;
        }
        if (path === "/clients/new") {
          openNewClientForm();
          return;
        }
        if (path.startsWith("/clients/")) {
          const id = decodeURIComponent(path.slice("/clients/".length).split("/")[0]);
          if (id) openClientDetail(id);
          return;
        }
        if (path === "/contracts") {
          setTargetContractId(null);
          setContractPrefill(null);
          navigateTab("contracts");
          return;
        }
        if (path === "/contracts/new") {
          const baseParam = sp.get("base");
          const periodParam = sp.get("period");
          openContractWithPrefill({
            clientId: sp.get("clientId") ?? undefined,
            price: sp.get("price") ?? undefined,
            down: sp.get("down") ?? undefined,
            months: sp.get("term") ?? sp.get("months") ?? undefined,
            markup: sp.get("markup") ?? undefined,
            markupBase: baseParam === "PRICE" || baseParam === "REMAINDER" ? baseParam : undefined,
            markupPeriod: periodParam === "MONTH" || periodParam === "TERM" ? periodParam : undefined,
          });
          return;
        }
        if (path.startsWith("/contracts/")) {
          const parts = path.slice("/contracts/".length).split("/");
          const id = decodeURIComponent(parts[0]);
          if (parts[1] === "print" && effectiveSnapshot) {
            const c = effectiveSnapshot.contracts.find((x) => x.id === id);
            if (c) printContract(c);
            return;
          }
          if (id) openContractDetail(id);
          return;
        }
        if (path === "/payments/new") {
          const cid = sp.get("contractId");
          if (cid && effectiveSnapshot) {
            const c = effectiveSnapshot.contracts.find((x) => x.id === cid);
            startPaymentFor(cid, c ? (c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount || c.remainingAmount) : undefined);
          } else {
            openNewPaymentForm();
          }
          return;
        }
        const receiptMatch = /^\/payments\/([^/]+)\/receipt$/.exec(path);
        if (receiptMatch) {
          const id = decodeURIComponent(receiptMatch[1]);
          if (id) openPaymentReceipt(id);
          return;
        }
        if (path === "/payments" || path.startsWith("/payments/")) {
          const v = sp.get("view");
          const m = sp.get("month");
          setTargetPaymentReceiptId(null);
          setPaymentsView(v === "calendar" ? "calendar" : "table");
          if (m && /^\d{4}-\d{2}$/.test(m)) setPaymentsCalMonth(m);
          navigateTab("payment");
          return;
        }
        if (path === "/debtors") {
          setDebtorsInitialTab(sp.get("tab") ?? "all");
          navigateTab("debtors");
          return;
        }

        const seg = path.slice(1).split("/")[0];
        const parsed = parseOfflineTabParam(seg);
        if (parsed) {
          navigateTab(parsed);
          return;
        }
        navigateTab("dashboard");
      } catch {
        navigateTab("dashboard");
      }
    },
    [
      effectiveSnapshot,
      navigateTab,
      openClientDetail,
      openContractDetail,
      openContractWithPrefill,
      openNewClientForm,
      openNewPaymentForm,
      openPaymentReceipt,
      printContract,
      startPaymentFor,
    ],
  );

  if (!pwaChecked || !localLoaded) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f3f7f4] dark:bg-[#07150f]">
        <div className="h-7 w-7 animate-spin rounded-full border-2 border-emerald-600 border-t-transparent" />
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
    triggerSyncNow: () => syncQueueNow(true),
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

  const renderBellButton = (compact = false) => (
    <NotificationBell
      userId={effectiveSnapshot.user?.name || "offline"}
      orgId={effectiveSnapshot.orgId}
      canManageSettings={effectiveSnapshot.permissions?.isOwner ?? effectiveSnapshot.user?.role === "OWNER"}
      compact={compact}
      offlineData={offlineNotifications}
      offlinePendingQueue={
        queue.length > 0
          ? {
              count: queue.length,
              errorCount: queueErrorCount,
              labels: queue.slice(0, 4).map(queueItemLabel),
              syncing,
              onSync: () => void syncQueueNow(true),
            }
          : null
      }
      onOpenChange={handleBellOpenChange}
    />
  );

  const bottomTabCls =
    "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium whitespace-nowrap text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  return (
    <>
      <PwaLockGate />

      <AppNavigationProvider onNavigate={handleAppNavigate} activeHref={tab === "payment" ? "/payments" : "/" + tab}>
      <CommandPalette
        role={(effectiveSnapshot.user?.role as Role) || "OWNER"}
        navItems={navItemsForPalette}
        offlineSearch={offlineSearch}
      />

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

              <SearchTriggerButton />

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
                      {renderBellButton(true)}
                      <SearchTriggerButton compact />
                      <button
                        type="button"
                        aria-expanded={menuOpen}
                        onClick={() => {
                          setMenuOpen((v) => !v);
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
                  <div className="min-w-0">
                    <div>
                      {queue.length > 0
                        ? `В очереди на отправку: ${queue.length}${queueErrorCount > 0 ? ` (ошибок: ${queueErrorCount})` : ""}`
                        : "Офлайн-режим — все изменения сохраняются на устройстве"}
                    </div>
                    {queueErrorCount > 0 && (
                      <div className="mt-0.5 text-[11px] text-rose-700 dark:text-rose-300">
                        {queue.find((q) => q.status === "error" && q.error)?.error || "Ошибка отправки — нажмите «Синхронизировать»"}
                      </div>
                    )}
                  </div>
                  {queue.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void syncQueueNow(true)}
                      disabled={syncing}
                      className="shrink-0 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-semibold text-white transition active:scale-95 disabled:opacity-60"
                    >
                      {syncing ? "Синхронизация…" : "Синхронизировать"}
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
                  initialView={paymentsView}
                  initialCalMonth={paymentsCalMonth}
                  initialReceiptId={targetPaymentReceiptId}
                  closeCashierTick={paymentsListTick}
                  onClearReceipt={() => setTargetPaymentReceiptId(null)}
                  onPreselectConsumed={() => {
                    setPresetPayContractId(null);
                    setPresetPayAmount(null);
                    setForceOpenPayForm(false);
                  }}
                />
              )}
              {tab === "debtors" && <OfflineDebtorsTab ctx={ctx} initialTab={debtorsInitialTab} />}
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
      </AppNavigationProvider>
    </>
  );
}
