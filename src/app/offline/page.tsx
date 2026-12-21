"use client";

import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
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
  withCrossTabSyncLock,
  resetOfflineOpToPending,
  saveOfflineSnapshot,
} from "@/lib/offlineDb";
import {
  applyOfflineQueueToSnapshot,
  createOfflineBlacklistAddOp,
  createOfflineCashboxTxOp,
  createOfflineClientCreateOp,
  createOfflineClientUpdateOp,
  createOfflineContractCreateOp,
  createOfflinePaymentOp,
  createOfflineTelegramBackupOp,
  createOfflineWhatsappReminderOp,
  fetchWithTimeout,
  isInstalledPwa,
  parseOfflineTabParam,
  reconcileSyncResults,
  type OfflineClient,
  type OfflineContract,
  type OfflineQueueItem,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";
import { buildOfflineContractPrintHtml, buildOfflineCsvExport } from "@/lib/offlineExports";
import { calcContract, formatRub, parsePercentBp, parseRub, type MarkupBaseT } from "@/lib/money";

type TabId = "dashboard" | "debtors" | "contracts" | "clients" | "payment" | "calculator" | "more";

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return "нет данных";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "нет данных";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, "0");
  const mi = String(d.getMinutes()).padStart(2, "0");
  return `${dd}.${mm}.${yyyy} ${hh}:${mi}`;
}

function formatIsoDateRu(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.slice(0, 10).split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.${parts[0]}`;
}

function todayLocalIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function queueItemLabel(item: OfflineQueueItem): string {
  switch (item.type) {
    case "payment":
      return `Оплата · Договор №${item.meta?.contractNumber ?? item.payload.contractId.slice(0, 6)} · ${formatRub(item.payload.amount)}`;
    case "client_create":
      return `Новый клиент · ${item.payload.fullName} (${item.payload.phone})`;
    case "client_update":
      return `Изменение клиента · ${item.meta?.clientName ?? item.payload.fullName ?? item.payload.clientId.slice(0, 8)}`;
    case "contract_create":
      return `Новый договор · ${item.payload.productName} · ${formatRub(item.payload.price)}`;
    case "cashbox_tx":
      return `${item.payload.direction === "IN" ? "Приход" : "Расход"} по кассе · ${formatRub(item.payload.amount)}`;
    case "blacklist_add":
      return `Чёрный список · ${item.payload.fullName || item.payload.phone}`;
    case "whatsapp_reminder":
      return `WhatsApp напоминание · ${item.payload.clientName || item.payload.clientPhone}`;
    case "telegram_backup":
      return "Бэкап базы в Telegram";
  }
}

export default function OfflinePage() {
  const [pwaChecked, setPwaChecked] = useState(false);
  const [isPwa, setIsPwa] = useState(false);
  const [online, setOnline] = useState(true);
  const [snapshot, setSnapshot] = useState<OfflineSnapshot | null>(null);
  const [queue, setQueue] = useState<OfflineQueueItem[]>([]);
  const [tab, setTab] = useState<TabId>("dashboard");
  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  // Payment form state
  const [payContractId, setPayContractId] = useState("");
  const [payCashboxId, setPayCashboxId] = useState("");
  const [payAmountRub, setPayAmountRub] = useState("");
  const [payDate, setPayDate] = useState(todayLocalIso);
  const [payComment, setPayComment] = useState("");

  // Cashbox tx form state
  const [showCashTxForm, setShowCashTxForm] = useState(false);
  const [txCashboxId, setTxCashboxId] = useState("");
  const [txDirection, setTxDirection] = useState<"IN" | "OUT">("OUT");
  const [txAmountRub, setTxAmountRub] = useState("");
  const [txDate, setTxDate] = useState(todayLocalIso);
  const [txNote, setTxNote] = useState("");

  // Client create & edit state
  const [showClientForm, setShowClientForm] = useState(false);
  const [clFullName, setClFullName] = useState("");
  const [clPhone, setClPhone] = useState("");
  const [clAddress, setClAddress] = useState("");
  const [clNote, setClNote] = useState("");

  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [editClName, setEditClName] = useState("");
  const [editClPhone, setEditClPhone] = useState("");
  const [editClAddress, setEditClAddress] = useState("");
  const [editClNote, setEditClNote] = useState("");

  // Contract create form state
  const [showContractForm, setShowContractForm] = useState(false);
  const [ctClientId, setCtClientId] = useState("");
  const [ctProduct, setCtProduct] = useState("");
  const [ctPrice, setCtPrice] = useState("");
  const [ctDown, setCtDown] = useState("0");
  const [ctMarkupPct, setCtMarkupPct] = useState("15");
  const [ctMonths, setCtMonths] = useState("6");
  const [ctBase, setCtBase] = useState<MarkupBaseT>("REMAINDER");
  const [ctStartDate, setCtStartDate] = useState(todayLocalIso);
  const [ctCashboxId, setCtCashboxId] = useState("");
  const [ctNote, setCtNote] = useState("");

  // Blacklist add form state
  const [blName, setBlName] = useState("");
  const [blPhone, setBlPhone] = useState("");
  const [blReason, setBlReason] = useState("");

  // Murabaha offline calculator state
  const [calcPrice, setCalcPrice] = useState("50000");
  const [calcDown, setCalcDown] = useState("10000");
  const [calcMarkupPct, setCalcMarkupPct] = useState("15");
  const [calcMonths, setCalcMonths] = useState("6");
  const [calcBase, setCalcBase] = useState<MarkupBaseT>("REMAINDER");

  const reloadLocal = useCallback(async () => {
    const [snap, q] = await Promise.all([
      loadOfflineSnapshot().catch(() => null),
      listOfflineQueue().catch(() => []),
    ]);
    setSnapshot(snap);
    setQueue(q);
    if (snap && snap.cashboxes.length > 0) {
      const firstId = snap.cashboxes[0].id;
      setPayCashboxId((prev) => (prev && snap.cashboxes.some((b) => b.id === prev) ? prev : firstId));
      setTxCashboxId((prev) => (prev && snap.cashboxes.some((b) => b.id === prev) ? prev : firstId));
      setCtCashboxId((prev) => (prev && snap.cashboxes.some((b) => b.id === prev) ? prev : firstId));
    }
    if (snap?.org?.defaultMarkupBp != null) {
      setCtMarkupPct((prev) => (prev === "15" ? String(snap.org!.defaultMarkupBp / 100) : prev));
    }
  }, []);

  useEffect(() => {
    const installed = isInstalledPwa();
    setIsPwa(installed);
    setPwaChecked(true);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);

    if (!installed) return;

    const requestedTab = parseOfflineTabParam(window.location.search);
    if (requestedTab) setTab(requestedTab);

    void reloadLocal();
    const onOnline = () => setOnline(true);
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
  }, [reloadLocal]);

  const effectiveSnapshot = useMemo(
    () => (snapshot ? applyOfflineQueueToSnapshot(snapshot, queue) : null),
    [snapshot, queue],
  );

  const clientsView = useMemo(() => effectiveSnapshot?.clients ?? [], [effectiveSnapshot]);
  const contractsView = useMemo(() => effectiveSnapshot?.contracts ?? [], [effectiveSnapshot]);
  const cashboxesView = useMemo(() => effectiveSnapshot?.cashboxes ?? [], [effectiveSnapshot]);
  const blacklistView = useMemo(() => effectiveSnapshot?.blacklist ?? [], [effectiveSnapshot]);
  const recentPaymentsView = useMemo(() => effectiveSnapshot?.recentPayments ?? [], [effectiveSnapshot]);
  const cashTxsView = useMemo(() => effectiveSnapshot?.cashboxTransactions ?? [], [effectiveSnapshot]);

  const activeContracts = useMemo(
    () => contractsView.filter((c) => c.status === "ACTIVE" && c.remainingAmount > 0),
    [contractsView],
  );

  const debtors = useMemo(
    () =>
      activeContracts
        .filter((c) => c.isOverdue)
        .sort((a, b) => b.daysOverdue - a.daysOverdue || b.overdueAmount - a.overdueAmount),
    [activeContracts],
  );

  const qNorm = search.trim().toLowerCase();

  const filteredDebtors = useMemo(() => {
    if (!qNorm) return debtors;
    return debtors.filter(
      (c) =>
        c.clientName.toLowerCase().includes(qNorm) ||
        c.clientPhone.toLowerCase().includes(qNorm) ||
        c.productName.toLowerCase().includes(qNorm) ||
        String(c.number).includes(qNorm),
    );
  }, [debtors, qNorm]);

  const filteredContracts = useMemo(() => {
    if (!qNorm) return contractsView;
    return contractsView.filter(
      (c) =>
        c.clientName.toLowerCase().includes(qNorm) ||
        c.clientPhone.toLowerCase().includes(qNorm) ||
        c.productName.toLowerCase().includes(qNorm) ||
        String(c.number).includes(qNorm),
    );
  }, [contractsView, qNorm]);

  const filteredClients = useMemo(() => {
    if (!qNorm) return clientsView;
    return clientsView.filter(
      (c) =>
        c.fullName.toLowerCase().includes(qNorm) ||
        c.phone.toLowerCase().includes(qNorm) ||
        (c.address ?? "").toLowerCase().includes(qNorm),
    );
  }, [clientsView, qNorm]);

  const pendingOps = useMemo(() => queue.filter((i) => i.status === "pending"), [queue]);
  const errorOps = useMemo(() => queue.filter((i) => i.status === "error"), [queue]);

  const calcResult = useMemo(() => {
    try {
      const price = parseRub(calcPrice);
      const downPayment = parseRub(calcDown);
      const markupBp = parsePercentBp(calcMarkupPct);
      const termMonths = Number.parseInt(calcMonths, 10);
      return {
        res: calcContract({
          price,
          downPayment,
          termMonths,
          markupBp,
          base: calcBase,
          roundTo: snapshot?.org?.roundTo ?? 100,
        }),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Проверьте параметры расчёта" };
    }
  }, [calcPrice, calcDown, calcMarkupPct, calcMonths, calcBase, snapshot?.org?.roundTo]);

  const contractPreview = useMemo(() => {
    try {
      const price = parseRub(ctPrice);
      const downPayment = parseRub(ctDown || "0");
      const markupBp = parsePercentBp(ctMarkupPct || "0");
      const termMonths = Number.parseInt(ctMonths, 10);
      return {
        res: calcContract({
          price,
          downPayment,
          termMonths,
          markupBp,
          base: ctBase,
          roundTo: snapshot?.org?.roundTo ?? 100,
        }),
      };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "" };
    }
  }, [ctPrice, ctDown, ctMarkupPct, ctMonths, ctBase, snapshot?.org?.roundTo]);

  const feedbackOk = (text: string) => {
    setNotice({ kind: "ok", text });
    playSuccessSound();
    triggerHaptic();
  };

  const handleRefreshSnapshot = useCallback(async () => {
    if (!online) {
      setNotice({ kind: "err", text: "Нет интернета — используются сохранённые локальные данные" });
      return;
    }
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await fetchWithTimeout("/api/offline/snapshot", { credentials: "same-origin", cache: "no-store" }, 9000);
      if (!res.ok) {
        setNotice({ kind: "err", text: "Не удалось обновить снимок (проверьте вход в аккаунт)" });
        return;
      }
      const data = (await res.json()) as OfflineSnapshot;
      await saveOfflineSnapshot(data);
      await reloadLocal();
      feedbackOk("Офлайн-данные обновлены с сервера");
    } catch {
      setNotice({ kind: "err", text: "Ошибка сети при обновлении снимка" });
    } finally {
      setRefreshing(false);
    }
  }, [online, reloadLocal]);

  const handleSyncNow = useCallback(async () => {
    if (!online) {
      setNotice({ kind: "err", text: "Нет интернета — операции отправятся автоматически при появлении сети" });
      return;
    }
    const q = await listOfflineQueue().catch(() => []);
    const pending = q.filter((i) => i.status === "pending");
    if (pending.length === 0) {
      setNotice({ kind: "ok", text: "Очередь пуста — все операции синхронизированы" });
      return;
    }
    const synced = await withCrossTabSyncLock(async () => {
      setSyncing(true);
      setNotice(null);
      try {
        const res = await fetchWithTimeout("/api/offline/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            operations: pending.map((op) => ({
              opId: op.opId,
              type: op.type,
              createdAt: op.createdAt,
              payload: op.payload,
            })),
          }),
        }, 18000);
        if (!res.ok) {
          const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
          setNotice({ kind: "err", text: errBody?.error || "Ошибка синхронизации с сервером" });
          return;
        }
        const data = (await res.json()) as { ok?: boolean; results?: OfflineSyncResultItem[] };
        if (!Array.isArray(data.results)) return;
        const summary = reconcileSyncResults(pending, data.results);
        if (summary.removedOpIds.length > 0) {
          await removeOfflineOps(summary.removedOpIds);
        }
        for (const item of summary.remainingQueue) {
          if (item.status === "error") {
            await markOfflineOpError(item.opId, item.error || "Ошибка синхронизации");
          }
        }
        if (summary.appliedCount > 0 || summary.duplicateCount > 0) {
          const snapRes = await fetchWithTimeout("/api/offline/snapshot", { credentials: "same-origin", cache: "no-store" }, 9000);
          if (snapRes.ok) {
            const fresh = (await snapRes.json()) as OfflineSnapshot;
            await saveOfflineSnapshot(fresh);
          }
        }
        await reloadLocal();
        if (summary.errorCount > 0) {
          setNotice({
            kind: "err",
            text: `Выполнено: ${summary.appliedCount + summary.duplicateCount}, ошибок: ${summary.errorCount}`,
          });
        } else {
          feedbackOk(`Синхронизировано операций: ${summary.appliedCount + summary.duplicateCount}`);
        }
      } catch {
        void registerBackgroundSync();
        setNotice({ kind: "err", text: "Сеть прервалась — попробуем отправить снова при восстановлении связи" });
      } finally {
        setSyncing(false);
      }
    });
    if (synced === null) {
      setNotice({ kind: "ok", text: "Синхронизация уже выполняется в другой вкладке" });
    }
  }, [online, reloadLocal]);

  const handleSelectForPayment = (contract: OfflineContract) => {
    setPayContractId(contract.id);
    const suggested = contract.overdueAmount > 0 ? contract.overdueAmount : contract.nextDueAmount || contract.monthlyPayment;
    setPayAmountRub(suggested > 0 ? String(Math.round(suggested / 100)) : "");
    setPayDate(todayLocalIso());
    setPayComment("");
    setTab("payment");
    setNotice(null);
    triggerHaptic();
  };

  const handleQueueWhatsappReminder = async (contract: OfflineContract) => {
    try {
      const prefix = snapshot?.org?.contractPrefix ?? "Д-";
      const amountLabel = formatRub(contract.overdueAmount > 0 ? contract.overdueAmount : contract.nextDueAmount || contract.remainingAmount);
      const text = `Здравствуйте, ${contract.clientName}! Напоминаем об оплате по договору №${prefix}${contract.number} (${contract.productName}) — сумма ${amountLabel}. ${snapshot?.orgName ?? "ГораСчёт"}`;
      const op = createOfflineWhatsappReminderOp({
        contractId: contract.id,
        contractNumber: contract.number,
        clientPhone: contract.clientPhone,
        clientName: contract.clientName,
        text,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      await reloadLocal();
      feedbackOk(`Напоминание в WhatsApp для ${contract.clientName} поставлено в очередь`);
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Не удалось поставить напоминание в очередь" });
    }
  };

  const handlePrintContract = (contract: OfflineContract) => {
    if (!effectiveSnapshot) return;
    const client = effectiveSnapshot.clients.find((c) => c.id === contract.clientId);
    const html = buildOfflineContractPrintHtml({
      org: effectiveSnapshot.org,
      orgName: effectiveSnapshot.orgName,
      contract,
      client,
    });
    const w = window.open("", "_blank");
    if (!w) {
      setNotice({ kind: "err", text: "Разрешите всплывающие окна для печати договора" });
      return;
    }
    w.document.open();
    w.document.write(html);
    w.document.close();
    triggerHaptic();
  };

  const handleExportCsv = () => {
    if (!effectiveSnapshot) return;
    const csv = buildOfflineCsvExport(effectiveSnapshot);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `goraschet-offline-${todayLocalIso()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    feedbackOk("Файл Excel (CSV) сформирован прямо на телефоне");
  };

  const handleQueueTelegramBackup = async () => {
    try {
      const op = createOfflineTelegramBackupOp();
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      await reloadLocal();
      feedbackOk("Бэкап в Telegram поставлен в очередь — отправится при появлении интернета");
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Ошибка постановки в очередь" });
    }
  };

  const handleSubmitOfflinePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const amount = parseRub(payAmountRub);
      const contract = contractsView.find((c) => c.id === payContractId);
      const cashbox = cashboxesView.find((b) => b.id === payCashboxId);
      const op = createOfflinePaymentOp({
        contractId: payContractId,
        cashboxId: payCashboxId,
        amount,
        paidAt: payDate,
        comment: payComment,
        contractNumber: contract?.number,
        clientName: contract?.clientName,
        cashboxName: cashbox?.name,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setPayAmountRub("");
      setPayComment("");
      await reloadLocal();
      feedbackOk(
        online
          ? "Оплата сохранена в очередь. Нажмите «Синхронизировать сейчас» или подождите автосинхронизацию."
          : "Оплата сохранена на телефоне и автоматически отправится на сервер при появлении интернета.",
      );
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте данные оплаты" });
    }
  };

  const handleSubmitCashboxTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const amount = parseRub(txAmountRub);
      const box = cashboxesView.find((b) => b.id === txCashboxId);
      const op = createOfflineCashboxTxOp({
        cashboxId: txCashboxId,
        cashboxName: box?.name,
        direction: txDirection,
        amount,
        date: txDate,
        note: txNote,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setTxAmountRub("");
      setTxNote("");
      setShowCashTxForm(false);
      await reloadLocal();
      feedbackOk(`${txDirection === "IN" ? "Приход" : "Расход"} по кассе сохранён локально и поставлен в очередь`);
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте данные операции" });
    }
  };

  const handleSubmitCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const op = createOfflineClientCreateOp({
        fullName: clFullName,
        phone: clPhone,
        address: clAddress,
        note: clNote,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setClFullName("");
      setClPhone("");
      setClAddress("");
      setClNote("");
      setShowClientForm(false);
      await reloadLocal();
      feedbackOk(`Клиент «${op.payload.fullName}» добавлен офлайн — можно сразу оформлять договор`);
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте данные клиента" });
    }
  };

  const startEditClient = (client: OfflineClient) => {
    setEditingClientId(client.id);
    setEditClName(client.fullName);
    setEditClPhone(client.phone);
    setEditClAddress(client.address ?? "");
    setEditClNote(client.note ?? "");
    setNotice(null);
  };

  const handleSubmitEditClient = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClientId) return;
    setNotice(null);
    try {
      const op = createOfflineClientUpdateOp({
        clientId: editingClientId,
        fullName: editClName,
        phone: editClPhone,
        address: editClAddress,
        note: editClNote,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setEditingClientId(null);
      await reloadLocal();
      feedbackOk("Изменения клиента сохранены и поставлены в очередь синхронизации");
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте данные клиента" });
    }
  };

  const handleSubmitCreateContract = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const price = parseRub(ctPrice);
      const downPayment = parseRub(ctDown || "0");
      const markupBp = parsePercentBp(ctMarkupPct || "0");
      const months = Number.parseInt(ctMonths, 10);
      const client = clientsView.find((c) => c.id === ctClientId);
      const box = cashboxesView.find((b) => b.id === ctCashboxId);
      const op = createOfflineContractCreateOp({
        clientId: ctClientId,
        clientName: client?.fullName,
        productName: ctProduct,
        price,
        downPayment,
        markupBp,
        months,
        markupBase: ctBase,
        startDate: ctStartDate,
        cashboxId: downPayment > 0 ? ctCashboxId : undefined,
        cashboxName: downPayment > 0 ? box?.name : undefined,
        note: ctNote,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setCtProduct("");
      setCtPrice("");
      setCtDown("0");
      setCtNote("");
      setShowContractForm(false);
      await reloadLocal();
      feedbackOk(`Договор «${op.payload.productName}» оформлен офлайн — график создан, можно печатать PDF`);
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте параметры договора" });
    }
  };

  const handleSubmitBlacklist = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      const op = createOfflineBlacklistAddOp({
        fullName: blName,
        phone: blPhone,
        reason: blReason,
      });
      await enqueueOfflineOp(op);
      void registerBackgroundSync();
      setBlName("");
      setBlPhone("");
      setBlReason("");
      await reloadLocal();
      feedbackOk("Запись добавлена в ЧС (синхронизируется при подключении к сети)");
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Проверьте данные ЧС" });
    }
  };

  const handleRetryOp = async (opId: string) => {
    await resetOfflineOpToPending(opId);
    await reloadLocal();
    if (online) void handleSyncNow();
  };

  const handleDeleteOp = async (opId: string) => {
    await removeOfflineOps([opId]);
    await reloadLocal();
  };

  const handleClearCache = async () => {
    await clearOfflineData();
    await reloadLocal();
    setNotice({ kind: "ok", text: "Офлайн-кэш и локальная очередь на телефоне полностью очищены" });
  };


  const totalPortfolio = useMemo(
    () => activeContracts.reduce((sum, c) => sum + c.remainingAmount, 0),
    [activeContracts],
  );
  const totalOverdue = useMemo(
    () => debtors.reduce((sum, c) => sum + c.overdueAmount, 0),
    [debtors],
  );
  const totalCash = useMemo(
    () => cashboxesView.reduce((sum, b) => sum + b.balance, 0),
    [cashboxesView],
  );

  const openTab = useCallback((next: TabId, sectionId?: string) => {
    setTab(next);
    setMenuOpen(false);
    setBellOpen(false);
    setNotice(null);
    triggerHaptic();
    if (sectionId) {
      setTimeout(() => {
        document.getElementById(sectionId)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
    }
  }, []);


  // В обычном браузере офлайн-режим отключён
  if (pwaChecked && !isPwa) {
    return (
      <div className="min-h-screen bg-[#f3f6f4] px-4 py-10 dark:bg-[#081510]">
        <div className="mx-auto max-w-md space-y-5">
          <div className="card space-y-4 text-center">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-600 text-2xl font-extrabold text-white shadow-md">
              ГС
            </div>
            <h1 className="text-xl font-extrabold text-[#0f241b] dark:text-white">
              Офлайн-режим доступен в установленном приложении
            </h1>
            <p className="text-sm leading-relaxed text-[#4a6659] dark:text-emerald-100/75">
              Чтобы работать без интернета, установите ГораСчёт на экран «Домой» телефона:
            </p>
            <div className="space-y-2 rounded-2xl bg-emerald-50/70 p-4 text-left text-xs leading-relaxed text-[#1b3a2d] dark:bg-emerald-950/40 dark:text-emerald-100/85">
              <p><strong>Android (Chrome):</strong> меню ⋮ → «Установить приложение» или «Добавить на главный экран».</p>
              <p><strong>iPhone (Safari):</strong> кнопка «Поделиться» → «На экран «Домой»».</p>
            </div>
            <Link href="/dashboard" className="btn w-full justify-center">
              Вернуться в ГораСчёт
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const prefix = effectiveSnapshot?.org?.contractPrefix ?? "Д-";
  const orgName = effectiveSnapshot?.orgName || "ГораСчёт";
  const alertCount = debtors.length + errorOps.length;

  const navGroups: { title: string; items: { key: string; id: TabId; sectionId?: string; label: string; icon: ReactNode; badge?: number }[] }[] = [
    {
      title: "РАБОТА",
      items: [
        { key: "dashboard", id: "dashboard", label: "Главная", icon: <span className="text-sm leading-none">◎︎</span> },
        { key: "clients", id: "clients", label: "Клиенты", icon: <UsersIcon className="h-[18px] w-[18px]" />, badge: clientsView.length || undefined },
        { key: "contracts", id: "contracts", label: "Договоры", icon: <span className="text-sm leading-none">▤︎</span>, badge: activeContracts.length || undefined },
        { key: "payment", id: "payment", label: "Оплаты и кассы", icon: <span className="text-sm leading-none">₽</span> },
        { key: "debtors", id: "debtors", label: "Должники", icon: <span className="text-sm leading-none">⚑︎</span>, badge: debtors.length || undefined },
      ],
    },
    {
      title: "ИНСТРУМЕНТЫ",
      items: [
        { key: "calculator", id: "calculator", label: "Калькулятор", icon: <span className="text-sm leading-none">⊞</span> },
        { key: "blacklist", id: "more", sectionId: "offline-blacklist", label: "Чёрный список", icon: <span className="text-sm leading-none">⊘</span>, badge: blacklistView.length || undefined },
        { key: "export", id: "more", sectionId: "offline-export", label: "Экспорт и отчёты", icon: <span className="text-sm leading-none">⇩</span> },
        { key: "sync", id: "more", sectionId: "offline-sync", label: "Синхронизация", icon: <span className="text-sm leading-none">⚙</span>, badge: pendingOps.length + errorOps.length || undefined },
      ],
    },
  ];

  const bellIconSvg = (cls: string) => (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cls}
      aria-hidden
    >
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </svg>
  );

  const renderSidebarNav = () => (
    <nav className="flex flex-col gap-3.5">
      {navGroups.map((g) => (
        <div key={g.title}>
          <div className="px-3.5 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
            {g.title}
          </div>
          <div className="flex flex-col gap-0.5">
            {g.items.map((item) => {
              const active = tab === item.id && !item.sectionId;
              return (
                <button
                  key={item.key}
                  type="button"
                  aria-current={active ? "page" : undefined}
                  onClick={() => openTab(item.id, item.sectionId)}
                  className="nav-link w-full text-left"
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300" aria-hidden>
                    {item.icon}
                  </span>
                  <span className="truncate">{item.label}</span>
                  {item.badge ? (
                    <span className={"ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold shadow-sm " + (item.id === "debtors" ? "bg-rose-600 text-white" : "bg-emerald-500/15 text-[#148f47] dark:text-emerald-300")}>
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );

  const userBox = (
    <div className="border-t border-[#0f2d1e]/[0.07] p-3.5 text-xs dark:border-emerald-400/10">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg, #21a038 0%, #12b5a6 100%)" }}
        >
          {orgName.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-[#0f241b] dark:text-white">{orgName}</div>
          <div className="muted truncate">
            {online ? "Синхронизировано" : "Локальная копия"} · {formatSyncTimestamp(effectiveSnapshot?.syncedAt)}
          </div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <ThemeToggle />
        {online && (
          <button
            type="button"
            onClick={() => void (pendingOps.length > 0 ? handleSyncNow() : handleRefreshSnapshot())}
            disabled={syncing || refreshing}
            className="btn-sec btn-sm rounded-full px-3 text-xs"
          >
            {syncing || refreshing ? "Обновление…" : "Обновить"}
          </button>
        )}
      </div>
    </div>
  );

  const bottomTabCls =
    "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium whitespace-nowrap text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  return (
    <>
      <PwaLockGate />
      <div className="min-h-screen flex flex-col">
        <div className="flex-1 md:flex">
          {/* Десктопная боковая панель — точная копия онлайн-кабинета ГораСчёт */}
          <aside className="no-print hidden w-72 shrink-0 p-3 md:sticky md:top-0 md:flex md:h-screen">
            <div className="flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[#0f2d1e]/[0.06] bg-white/88 shadow-[0_10px_36px_rgba(15,45,30,0.06)] backdrop-blur-xl dark:border-emerald-400/12 dark:bg-[#121f1a]/90">
              <div className="flex items-center justify-between gap-2 px-4 py-3.5">
                <button
                  type="button"
                  onClick={() => openTab("dashboard")}
                  className="group flex items-center gap-2.5 font-bold tracking-tight text-[#0d2118] dark:text-white"
                >
                  <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl transition-transform duration-300 group-hover:scale-105" />
                  <span className="text-[18px] leading-none">ГораСчёт</span>
                </button>
                <button
                  type="button"
                  aria-label="Уведомления"
                  onClick={() => setBellOpen((v) => !v)}
                  className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4fbf7] text-[#2c473a] transition hover:border-emerald-300 hover:bg-[#ecfdf3] dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
                >
                  {bellIconSvg("h-[18px] w-[18px]")}
                  {alertCount > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                      {alertCount > 9 ? "9+" : alertCount}
                    </span>
                  )}
                </button>
              </div>
              <div className="px-3 pb-2.5">
                <button
                  type="button"
                  onClick={() => setSearchOpen((v) => !v)}
                  className="flex w-full items-center justify-between rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f4f8f5] px-3.5 py-2 text-xs font-medium text-[#567164] transition hover:bg-emerald-50/70 dark:border-emerald-400/10 dark:bg-[#0d1c16] dark:text-emerald-200/60"
                >
                  <span>Поиск…</span>
                  <span className="rounded-md bg-white px-1.5 py-0.5 text-[10px] shadow-sm dark:bg-[#162921]">⌘K</span>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto px-2.5 pb-4">{renderSidebarNav()}</div>
              {userBox}
            </div>
          </aside>

          <div className="min-w-0 flex-1">
            {/* Мобильная шапка — точная копия MobileMenu онлайн-кабинета */}
            <header
              className="no-print sticky top-0 z-40 px-3 pt-2.5 md:hidden"
              style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
            >
              <div className="relative">
                {menuOpen && (
                  <div
                    aria-hidden
                    onClick={() => setMenuOpen(false)}
                    className="fixed inset-0 -z-10 bg-[#06160f]/35 backdrop-blur-[2px] dark:bg-black/55"
                  />
                )}
                <div className="relative overflow-hidden rounded-[22px] border border-white/65 bg-white/75 shadow-[0_6px_24px_rgba(15,45,30,0.08)] backdrop-blur-xl backdrop-saturate-150 dark:border-emerald-300/15 dark:bg-[#0d1f17]/75 dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <button
                      type="button"
                      onClick={() => openTab("dashboard")}
                      className="flex items-center gap-2 font-bold tracking-tight text-[#0d2118] dark:text-white"
                    >
                      <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg" />
                      <span>ГораСчёт</span>
                    </button>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Уведомления"
                        onClick={() => {
                          setBellOpen((v) => !v);
                          setMenuOpen(false);
                        }}
                        className="btn-sec btn-sm relative flex h-8 w-8 items-center justify-center rounded-full p-0"
                      >
                        {bellIconSvg("h-4 w-4")}
                        {alertCount > 0 && (
                          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                            {alertCount > 9 ? "9+" : alertCount}
                          </span>
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSearchOpen((v) => !v);
                          setMenuOpen(false);
                        }}
                        className="btn-sec btn-sm rounded-full px-3"
                      >
                        Поиск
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
                    <div className="offline-tab-enter max-h-[calc(100dvh-11rem)] overflow-y-auto overscroll-contain border-t border-[#0f2d1e]/[0.06] bg-white/40 px-2.5 pb-2 pt-2.5 backdrop-blur-2xl backdrop-saturate-150 dark:border-emerald-400/10 dark:bg-[#0d1f17]/30">
                      {renderSidebarNav()}
                      <div className="mt-2">{userBox}</div>
                    </div>
                  )}
                </div>
              </div>
            </header>

            {/* Поповер уведомлений */}
            {bellOpen && (
              <div className="offline-tab-enter no-print fixed inset-x-3 top-20 z-50 mx-auto max-w-md rounded-3xl border border-[#0f2d1e]/[0.08] bg-white/95 p-4 shadow-2xl backdrop-blur-xl dark:border-emerald-400/15 dark:bg-[#10231b]/95 md:left-76 md:right-auto md:top-16 md:w-88">
                <div className="mb-3 flex items-center justify-between">
                  <div className="text-sm font-bold text-[#0f241b] dark:text-white">Уведомления</div>
                  <button type="button" onClick={() => setBellOpen(false)} className="muted text-xs">
                    Закрыть
                  </button>
                </div>
                <div className="space-y-2 text-xs">
                  {debtors.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => openTab("debtors")}
                      className="flex w-full items-center justify-between rounded-2xl bg-rose-50/80 px-3 py-2.5 text-left text-rose-900 dark:bg-rose-950/40 dark:text-rose-200"
                    >
                      <span>⚑ Просроченные платежи: {debtors.length}</span>
                      <span className="font-bold">{formatRub(totalOverdue)}</span>
                    </button>
                  ) : (
                    <div className="rounded-2xl bg-emerald-50/70 px-3 py-2.5 text-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                      Просроченных платежей нет
                    </div>
                  )}
                  {(pendingOps.length > 0 || errorOps.length > 0) && (
                    <button
                      type="button"
                      onClick={() => openTab("more")}
                      className="flex w-full items-center justify-between rounded-2xl bg-amber-50/80 px-3 py-2.5 text-left text-amber-900 dark:bg-amber-950/40 dark:text-amber-200"
                    >
                      <span>В очереди отправки: {pendingOps.length}{errorOps.length > 0 ? ` · ош: ${errorOps.length}` : ""}</span>
                      <span className="font-semibold">Открыть →</span>
                    </button>
                  )}
                  <div className="muted pt-1 text-[11px]">
                    Последнее обновление: {formatSyncTimestamp(effectiveSnapshot?.syncedAt)}
                  </div>
                </div>
              </div>
            )}

            {/* Основной контент — точная сетка AppLayout */}
            <main className="mx-auto max-w-6xl space-y-5 p-4 pb-28 sm:p-6 md:pb-10">
              {/* Панель быстрого поиска */}
              {searchOpen && (
                <div className="offline-tab-enter card !p-3">
                  <div className="flex items-center gap-2">
                    <SearchBox
                      value={search}
                      onChange={setSearch}
                      placeholder="Поиск по ФИО, телефону, товару или № договора…"
                    />
                    <button type="button" onClick={() => setSearchOpen(false)} className="btn-sec btn-sm shrink-0 rounded-full px-3">
                      ✕
                    </button>
                  </div>
                </div>
              )}

              {notice && (
                <div
                  className={
                    "rounded-2xl px-4 py-3 text-xs font-medium " +
                    (notice.kind === "ok"
                      ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/60 dark:text-emerald-200"
                      : "bg-rose-50 text-rose-900 dark:bg-rose-950/60 dark:text-rose-200")
                  }
                >
                  {notice.text}
                </div>
              )}

              <div key={tab} className="offline-tab-enter">
              {/* Вкладка: Главная (Dashboard) */}
              {tab === "dashboard" && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Главная</h1>
                      <p className="muted mt-0.5 text-sm">{orgName}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setShowClientForm(true);
                          openTab("clients");
                        }}
                        className="btn-sec btn-sm"
                      >
                        + Клиент
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShowContractForm(true);
                          openTab("contracts");
                        }}
                        className="btn btn-sm"
                      >
                        + Договор
                      </button>
                    </div>
                  </div>

                  {/* KPI карточки в стиле Сбера */}
                  <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                    <button type="button" onClick={() => openTab("contracts")} className="card text-left transition hover:shadow-md">
                      <div className="muted text-xs font-medium">Действующие договоры</div>
                      <div className="mt-1.5 text-2xl font-extrabold text-[#0f241b] dark:text-white">{activeContracts.length}</div>
                      <div className="muted mt-0.5 text-[11px]">Всего в базе: {contractsView.length}</div>
                    </button>
                    <button type="button" onClick={() => openTab("contracts")} className="card text-left transition hover:shadow-md">
                      <div className="muted text-xs font-medium">Остаток портфеля</div>
                      <div className="mt-1.5 text-2xl font-extrabold text-[#148f47] dark:text-emerald-300">{formatRub(totalPortfolio)}</div>
                      <div className="muted mt-0.5 text-[11px]">Клиентов: {clientsView.length}</div>
                    </button>
                    <button type="button" onClick={() => openTab("debtors")} className="card text-left transition hover:shadow-md">
                      <div className="muted text-xs font-medium">Просрочено</div>
                      <div className="mt-1.5 text-2xl font-extrabold text-rose-600 dark:text-rose-400">{formatRub(totalOverdue)}</div>
                      <div className="muted mt-0.5 text-[11px]">Должников: {debtors.length}</div>
                    </button>
                    <button type="button" onClick={() => openTab("payment")} className="card text-left transition hover:shadow-md">
                      <div className="muted text-xs font-medium">В кассах</div>
                      <div className="mt-1.5 text-2xl font-extrabold text-[#0f241b] dark:text-white">{formatRub(totalCash)}</div>
                      <div className="muted mt-0.5 text-[11px]">Касс: {cashboxesView.length}</div>
                    </button>
                  </div>

                  {/* Быстрые действия */}
                  <div className="grid gap-3 sm:grid-cols-3">
                    <button type="button" onClick={() => openTab("payment")} className="card flex items-center gap-3 text-left transition hover:shadow-md">
                      <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-xl font-bold text-white shadow-sm"
                        style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
                      >
                        ₽
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0f241b] dark:text-white">Принять оплату</div>
                        <div className="muted text-xs">По действующему договору</div>
                      </div>
                    </button>
                    <button type="button" onClick={() => openTab("calculator")} className="card flex items-center gap-3 text-left transition hover:shadow-md">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-lg font-bold text-[#148f47] dark:text-emerald-300">
                        ⊞
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0f241b] dark:text-white">Калькулятор</div>
                        <div className="muted text-xs">Расчёт рассрочки и графика</div>
                      </div>
                    </button>
                    <button type="button" onClick={() => openTab("more")} className="card flex items-center gap-3 text-left transition hover:shadow-md">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/12 text-lg font-bold text-[#148f47] dark:text-emerald-300">
                        ⚙
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-[#0f241b] dark:text-white">Инструменты</div>
                        <div className="muted text-xs">ЧС, экспорт Excel, синхронизация</div>
                      </div>
                    </button>
                  </div>

                  {/* Просрочки на главной */}
                  <div className="card space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Требуют внимания</h2>
                      <button type="button" onClick={() => openTab("debtors")} className="text-xs font-semibold text-[#148f47] dark:text-emerald-300">
                        Все должники →
                      </button>
                    </div>
                    {debtors.length === 0 ? (
                      <p className="muted py-3 text-sm">Просроченных договоров нет.</p>
                    ) : (
                      <div className="space-y-2">
                        {debtors.slice(0, 5).map((c) => (
                          <div key={c.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f5f8f6] px-3.5 py-2.5 dark:bg-[#0d1d16]">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-semibold text-[#0f241b] dark:text-white">{c.clientName}</div>
                              <div className="muted truncate text-xs">
                                {prefix}{c.number} · {c.productName} · {c.daysOverdue} дн.
                              </div>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-rose-600 dark:text-rose-400">{formatRub(c.overdueAmount)}</span>
                              <button type="button" onClick={() => handleSelectForPayment(c)} className="btn !px-3 !py-1.5 text-xs">
                                Оплата
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Вкладка: Должники */}
              {tab === "debtors" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Должники</h1>
                      <p className="muted mt-0.5 text-sm">
                        {filteredDebtors.length} в списке · просрочено {formatRub(totalOverdue)}
                      </p>
                    </div>
                  </div>
                  <SearchBox
                    value={search}
                    onChange={setSearch}
                    placeholder="Поиск по ФИО, телефону, товару или № договора…"
                  />
                  {filteredDebtors.length === 0 ? (
                    <div className="card py-8 text-center text-sm text-[#567164] dark:text-emerald-200/70">
                      {effectiveSnapshot
                        ? "Просроченных договоров нет"
                        : "Данные ещё не загружены. Откройте приложение с интернетом один раз."}
                    </div>
                  ) : (
                    filteredDebtors.map((c) => (
                      <div key={c.id} className="card space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="truncate text-sm font-bold text-[#0f241b] dark:text-white">{c.clientName}</div>
                            <div className="muted text-xs">
                              {prefix}{c.number} · {c.productName}
                            </div>
                            <div className="muted text-xs">{c.clientPhone}</div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-extrabold text-rose-600 dark:text-rose-400">
                              {formatRub(c.overdueAmount)}
                            </div>
                            <div className="text-[11px] font-medium text-rose-600/80 dark:text-rose-300">
                              Просрочка {c.daysOverdue} дн.
                            </div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-900/5 pt-2 text-xs dark:border-emerald-300/10">
                          <span className="muted">Остаток: {formatRub(c.remainingAmount)}</span>
                          <div className="flex items-center gap-2">
                            <a href={`tel:${c.clientPhone}`} className="btn-sec btn-sm rounded-full px-3">
                              Позвонить
                            </a>
                            <button
                              type="button"
                              onClick={() => handleQueueWhatsappReminder(c)}
                              className="btn-sec btn-sm rounded-full px-3"
                            >
                              WhatsApp
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSelectForPayment(c)}
                              className="btn btn-sm"
                            >
                              Принять оплату
                            </button>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Вкладка: Договоры */}
              {tab === "contracts" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Договоры</h1>
                      <p className="muted mt-0.5 text-sm">{filteredContracts.length} в списке</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowContractForm((v) => !v)}
                      className="btn btn-sm"
                    >
                      {showContractForm ? "Скрыть форму" : "+ Договор"}
                    </button>
                  </div>

                  <SearchBox
                    value={search}
                    onChange={setSearch}
                    placeholder="Поиск по ФИО, телефону, товару или № договора…"
                  />

                  {showContractForm && (
                    <form onSubmit={handleSubmitCreateContract} className="card space-y-3">
                      <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Новый договор</h2>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="label">Клиент *</label>
                          <select
                            className="input"
                            value={ctClientId}
                            onChange={(e) => setCtClientId(e.target.value)}
                            required
                          >
                            <option value="">Выберите клиента…</option>
                            {clientsView.map((cl) => (
                              <option key={cl.id} value={cl.id}>
                                {cl.fullName} ({cl.phone})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="label">Товар *</label>
                          <input
                            className="input"
                            value={ctProduct}
                            onChange={(e) => setCtProduct(e.target.value)}
                            placeholder="Например, iPhone 16 Pro 256 ГБ"
                            required
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                        <div>
                          <label className="label">Цена, ₽ *</label>
                          <input className="input" inputMode="decimal" value={ctPrice} onChange={(e) => setCtPrice(e.target.value)} required />
                        </div>
                        <div>
                          <label className="label">Первый взнос, ₽</label>
                          <input className="input" inputMode="decimal" value={ctDown} onChange={(e) => setCtDown(e.target.value)} />
                        </div>
                        <div>
                          <label className="label">Наценка, %</label>
                          <input className="input" inputMode="decimal" value={ctMarkupPct} onChange={(e) => setCtMarkupPct(e.target.value)} />
                        </div>
                        <div>
                          <label className="label">Срок, мес.</label>
                          <input className="input" inputMode="numeric" value={ctMonths} onChange={(e) => setCtMonths(e.target.value)} required />
                        </div>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-3">
                        <div>
                          <label className="label">База наценки</label>
                          <select className="input" value={ctBase} onChange={(e) => setCtBase(e.target.value as MarkupBaseT)}>
                            <option value="REMAINDER">На остаток</option>
                            <option value="PRICE">На полную цену</option>
                          </select>
                        </div>
                        <div>
                          <label className="label">Дата оформления</label>
                          <input type="date" className="input" value={ctStartDate} onChange={(e) => setCtStartDate(e.target.value)} />
                        </div>
                        <div>
                          <label className="label">Касса для взноса</label>
                          <select className="input" value={ctCashboxId} onChange={(e) => setCtCashboxId(e.target.value)}>
                            <option value="">Без взноса</option>
                            {cashboxesView.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="label">Примечание</label>
                        <input className="input" value={ctNote} onChange={(e) => setCtNote(e.target.value)} placeholder="Серийный номер / комментарий" />
                      </div>
                      {"res" in contractPreview && contractPreview.res && (
                        <div className="rounded-2xl bg-emerald-50/80 p-3 text-xs text-emerald-950 dark:bg-emerald-950/50 dark:text-emerald-100">
                          Итого к оплате: <strong>{formatRub(contractPreview.res.total)}</strong> · Наценка:{" "}
                          <strong>{formatRub(contractPreview.res.markup)}</strong> · Платёж в месяц:{" "}
                          <strong>{formatRub(contractPreview.res.monthly)}</strong>
                        </div>
                      )}
                      <button type="submit" className="btn w-full justify-center">
                        Оформить договор
                      </button>
                    </form>
                  )}

                  {filteredContracts.length === 0 ? (
                    <div className="card py-8 text-center text-sm text-[#567164] dark:text-emerald-200/70">
                      Договоров не найдено
                    </div>
                  ) : (
                    filteredContracts.map((c) => (
                      <div key={c.id} className="card space-y-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-bold text-[#0f241b] dark:text-white">
                                {prefix}{c.number} · {c.productName}
                              </span>
                            </div>
                            <div className="muted text-xs">
                              {c.clientName} · {c.clientPhone}
                            </div>
                            <div className="muted text-[11px]">
                              Оформлен {formatIsoDateRu(c.startDate)} · {(c.months ?? 0)} мес. · платёж {formatRub(c.monthlyPayment)}
                            </div>
                          </div>
                          <div className="shrink-0 text-right">
                            <div className="text-sm font-extrabold text-[#0f241b] dark:text-white">
                              {formatRub(c.remainingAmount)}
                            </div>
                            <div className="muted text-[11px]">из {formatRub(c.totalAmount)}</div>
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-emerald-900/5 pt-2 text-xs dark:border-emerald-300/10">
                          <span className="muted">
                            {c.status === "CLOSED"
                              ? "Закрыт"
                              : c.nextDueDate
                                ? `След. платёж: ${formatIsoDateRu(c.nextDueDate)} (${formatRub(c.nextDueAmount)})`
                                : "Действующий"}
                          </span>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handlePrintContract(c)}
                              className="btn-sec btn-sm rounded-full px-3"
                            >
                              Печать / PDF
                            </button>
                            {c.status === "ACTIVE" && c.remainingAmount > 0 && (
                              <button
                                type="button"
                                onClick={() => handleSelectForPayment(c)}
                                className="btn btn-sm"
                              >
                                Принять оплату
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Вкладка: Клиенты */}
              {tab === "clients" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Клиенты</h1>
                      <p className="muted mt-0.5 text-sm">{filteredClients.length} в списке</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowClientForm((v) => !v)}
                      className="btn btn-sm"
                    >
                      {showClientForm ? "Скрыть форму" : "+ Клиент"}
                    </button>
                  </div>

                  <SearchBox
                    value={search}
                    onChange={setSearch}
                    placeholder="Поиск по ФИО, телефону или адресу…"
                  />

                  {showClientForm && (
                    <form onSubmit={handleSubmitCreateClient} className="card space-y-3">
                      <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Новый клиент</h2>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <label className="label">ФИО *</label>
                          <input className="input" value={clFullName} onChange={(e) => setClFullName(e.target.value)} required />
                        </div>
                        <div>
                          <label className="label">Телефон *</label>
                          <input className="input" value={clPhone} onChange={(e) => setClPhone(e.target.value)} placeholder="+7..." required />
                        </div>
                        <div>
                          <label className="label">Адрес</label>
                          <input className="input" value={clAddress} onChange={(e) => setClAddress(e.target.value)} />
                        </div>
                        <div>
                          <label className="label">Заметка</label>
                          <input className="input" value={clNote} onChange={(e) => setClNote(e.target.value)} />
                        </div>
                      </div>
                      <button type="submit" className="btn w-full justify-center">
                        Сохранить клиента
                      </button>
                    </form>
                  )}

                  {filteredClients.length === 0 ? (
                    <div className="card py-8 text-center text-sm text-[#567164] dark:text-emerald-200/70">
                      Клиентов не найдено
                    </div>
                  ) : (
                    filteredClients.map((cl: OfflineClient) => {
                      const isEditing = editingClientId === cl.id;
                      return (
                        <div key={cl.id} className="card space-y-2.5">
                          {isEditing ? (
                            <form onSubmit={handleSubmitEditClient} className="offline-tab-enter space-y-2.5">
                              <div className="grid gap-2.5 sm:grid-cols-2">
                                <input className="input" value={editClName} onChange={(e) => setEditClName(e.target.value)} required />
                                <input className="input" value={editClPhone} onChange={(e) => setEditClPhone(e.target.value)} required />
                                <input className="input" value={editClAddress} onChange={(e) => setEditClAddress(e.target.value)} placeholder="Адрес" />
                                <input className="input" value={editClNote} onChange={(e) => setEditClNote(e.target.value)} placeholder="Заметка" />
                              </div>
                              <div className="flex gap-2">
                                <button type="submit" className="btn btn-sm">Сохранить</button>
                                <button type="button" onClick={() => setEditingClientId(null)} className="btn-sec btn-sm">
                                  Отмена
                                </button>
                              </div>
                            </form>
                          ) : (
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="truncate text-sm font-bold text-[#0f241b] dark:text-white">{cl.fullName}</div>
                                <div className="muted text-xs">{cl.phone}</div>
                                {cl.address && <div className="muted text-xs">{cl.address}</div>}
                                {cl.note && <div className="muted text-[11px]">{cl.note}</div>}
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <a href={`tel:${cl.phone}`} className="btn-sec btn-sm rounded-full px-3">
                                  Позвонить
                                </a>
                                <button
                                  type="button"
                                  onClick={() => startEditClient(cl)}
                                  className="btn-sec btn-sm rounded-full px-3"
                                >
                                  Изменить
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* Вкладка: Оплаты и кассы */}
              {tab === "payment" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                      <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Оплаты</h1>
                      <p className="muted mt-0.5 text-sm">В кассах {formatRub(totalCash)}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCashTxForm((v) => !v)}
                      className="btn-sec btn-sm"
                    >
                      {showCashTxForm ? "Скрыть" : "+ Приход / расход"}
                    </button>
                  </div>

                  {/* Кассы */}
                  <div className="card space-y-3">
                    <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Кассы</h2>
                    <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                      {cashboxesView.map((b) => (
                        <div key={b.id} className="rounded-2xl bg-[#f5f8f6] px-3.5 py-2.5 dark:bg-[#0d1d16]">
                          <div className="muted text-xs">{b.name}</div>
                          <div className="mt-0.5 text-base font-extrabold text-[#0f241b] dark:text-white">{formatRub(b.balance)}</div>
                        </div>
                      ))}
                    </div>

                    {showCashTxForm && (
                      <form onSubmit={handleSubmitCashboxTx} className="offline-tab-enter space-y-3 border-t border-emerald-900/10 pt-3 dark:border-emerald-300/10">
                        <div className="grid gap-3 sm:grid-cols-2">
                          <div>
                            <label className="label">Касса</label>
                            <select className="input" value={txCashboxId} onChange={(e) => setTxCashboxId(e.target.value)} required>
                              {cashboxesView.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="label">Тип</label>
                            <select className="input" value={txDirection} onChange={(e) => setTxDirection(e.target.value as "IN" | "OUT")}>
                              <option value="OUT">Расход</option>
                              <option value="IN">Приход</option>
                            </select>
                          </div>
                          <div>
                            <label className="label">Сумма, ₽</label>
                            <input className="input" inputMode="decimal" value={txAmountRub} onChange={(e) => setTxAmountRub(e.target.value)} required />
                          </div>
                          <div>
                            <label className="label">Дата</label>
                            <input type="date" className="input" value={txDate} onChange={(e) => setTxDate(e.target.value)} required />
                          </div>
                        </div>
                        <div>
                          <label className="label">Комментарий</label>
                          <input className="input" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Аренда / инкассация / закупка" />
                        </div>
                        <button type="submit" className="btn w-full justify-center">
                          Сохранить операцию
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Приём оплаты по договору */}
                  <div className="card space-y-3">
                    <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Принять оплату по договору</h2>
                    {activeContracts.length === 0 ? (
                      <p className="muted text-sm">Нет активных договоров с остатком.</p>
                    ) : (
                      <form onSubmit={handleSubmitOfflinePayment} className="space-y-3">
                        <div>
                          <label className="label">Договор *</label>
                          <select
                            className="input"
                            value={payContractId}
                            onChange={(e) => {
                              const id = e.target.value;
                              setPayContractId(id);
                              const c = activeContracts.find((x) => x.id === id);
                              if (c) {
                                const suggested = c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount > 0 ? c.nextDueAmount : c.monthlyPayment;
                                if (suggested > 0) setPayAmountRub(String(Math.round(suggested / 100)));
                              }
                            }}
                            required
                          >
                            <option value="">Выберите договор…</option>
                            {activeContracts.map((c) => (
                              <option key={c.id} value={c.id}>
                                {prefix}{c.number} · {c.clientName} · {c.productName} (остаток {formatRub(c.remainingAmount)})
                              </option>
                            ))}
                          </select>
                        </div>
                        <div className="grid gap-3 sm:grid-cols-3">
                          <div>
                            <label className="label">Сумма, ₽ *</label>
                            <input className="input" inputMode="decimal" value={payAmountRub} onChange={(e) => setPayAmountRub(e.target.value)} required />
                          </div>
                          <div>
                            <label className="label">Касса *</label>
                            <select className="input" value={payCashboxId} onChange={(e) => setPayCashboxId(e.target.value)} required>
                              {cashboxesView.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.name}
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="label">Дата</label>
                            <input type="date" className="input" value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
                          </div>
                        </div>
                        <div>
                          <label className="label">Комментарий</label>
                          <input className="input" value={payComment} onChange={(e) => setPayComment(e.target.value)} placeholder="Необязательно" />
                        </div>
                        <button type="submit" className="btn w-full justify-center">
                          Принять оплату
                        </button>
                      </form>
                    )}
                  </div>

                  {/* Последние оплаты */}
                  {recentPaymentsView.length > 0 && (
                    <div className="card space-y-2.5">
                      <h3 className="text-sm font-bold text-[#0f241b] dark:text-white">Последние оплаты</h3>
                      <div className="space-y-2">
                        {recentPaymentsView.slice(0, 15).map((p) => (
                          <div key={p.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f5f8f6] px-3.5 py-2 text-xs dark:bg-[#0d1d16]">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#0f241b] dark:text-white">
                                {p.clientName} · {prefix}{p.contractNumber}
                              </div>
                              <div className="muted">
                                {formatIsoDateRu(p.date)} · {p.cashboxName}
                              </div>
                            </div>
                            <span className="shrink-0 font-bold text-[#148f47] dark:text-emerald-300">+{formatRub(p.amount)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Последние движения по кассам */}
                  {cashTxsView.length > 0 && (
                    <div className="card space-y-2.5">
                      <h3 className="text-sm font-bold text-[#0f241b] dark:text-white">Последние движения по кассам</h3>
                      <div className="space-y-2">
                        {cashTxsView.slice(0, 15).map((t) => {
                          const isIn = t.amount >= 0;
                          const cbName = cashboxesView.find((b) => b.id === t.cashboxId)?.name ?? "Касса";
                          return (
                            <div key={t.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f5f8f6] px-3.5 py-2 text-xs dark:bg-[#0d1d16]">
                              <div className="min-w-0">
                                <div className="truncate font-semibold text-[#0f241b] dark:text-white">{t.note || (isIn ? "Приход" : "Расход")}</div>
                                <div className="muted">
                                  {formatIsoDateRu(t.date)} · {cbName}
                                </div>
                              </div>
                              <span className={"shrink-0 font-bold " + (isIn ? "text-[#148f47] dark:text-emerald-300" : "text-rose-600 dark:text-rose-400")}>
                                {isIn ? "+" : "−"}{formatRub(Math.abs(t.amount))}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Вкладка: Калькулятор */}
              {tab === "calculator" && (
                <div className="space-y-4">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Калькулятор рассрочки</h1>
                    <p className="muted mt-0.5 text-sm">Расчёт по договору мурабахи без процентов и штрафов</p>
                  </div>
                  <div className="grid gap-5 lg:grid-cols-2">
                    <div className="card space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="label">Цена товара, ₽</span>
                          <input className="input text-lg font-bold tabular-nums" inputMode="decimal" value={calcPrice} onChange={(e) => setCalcPrice(e.target.value)} />
                        </label>
                        <label className="block">
                          <span className="label">Первый взнос, ₽</span>
                          <input className="input text-lg font-bold tabular-nums" inputMode="decimal" value={calcDown} onChange={(e) => setCalcDown(e.target.value)} />
                        </label>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <label className="block">
                          <span className="label">Наценка, %</span>
                          <input className="input font-semibold tabular-nums" inputMode="decimal" value={calcMarkupPct} onChange={(e) => setCalcMarkupPct(e.target.value)} />
                        </label>
                        <label className="block">
                          <span className="label">Срок, мес.</span>
                          <input className="input font-semibold tabular-nums" inputMode="numeric" value={calcMonths} onChange={(e) => setCalcMonths(e.target.value)} />
                        </label>
                      </div>
                      <div>
                        <span className="label">Расчёт наценки</span>
                        <div className="flex flex-wrap gap-1 rounded-full bg-[#e4f3eb] p-1 dark:bg-[#13221c]" role="group" aria-label="База наценки">
                          <button
                            type="button"
                            onClick={() => setCalcBase("REMAINDER")}
                            className={
                              "flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold leading-4 transition cursor-pointer " +
                              (calcBase === "REMAINDER"
                                ? "bg-white text-[#0d2118] shadow-sm ring-1 ring-emerald-500/30 dark:bg-[#193026] dark:text-white"
                                : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/65 dark:hover:text-white")
                            }
                          >
                            {calcBase === "REMAINDER" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
                            от остатка
                          </button>
                          <button
                            type="button"
                            onClick={() => setCalcBase("PRICE")}
                            className={
                              "flex min-w-0 flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold leading-4 transition cursor-pointer " +
                              (calcBase === "PRICE"
                                ? "bg-white text-[#0d2118] shadow-sm ring-1 ring-emerald-500/30 dark:bg-[#193026] dark:text-white"
                                : "text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/65 dark:hover:text-white")
                            }
                          >
                            {calcBase === "PRICE" && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />}
                            от цены
                          </button>
                          <span className="flex min-w-0 flex-1 cursor-default select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-white px-3 py-1.5 text-xs font-semibold leading-4 text-[#0d2118] shadow-sm ring-1 ring-emerald-500/30 dark:bg-[#193026] dark:text-white">
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" aria-hidden />
                            за весь срок
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="card">
                      {"res" in calcResult && calcResult.res ? (
                        <div className="space-y-4">
                          <div className="sber-banner rounded-[24px] p-5">
                            <div className="relative z-10 text-xs font-semibold uppercase tracking-wider text-emerald-200/80">
                              Платёж в месяц
                            </div>
                            <div className="relative z-10 mt-1 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
                              {formatRub(calcResult.res.monthly)}
                            </div>
                            <div className="relative z-10 mt-2 text-xs text-emerald-100/80">
                              {calcResult.res.lastPayment !== calcResult.res.monthly
                                ? `последний — ${formatRub(calcResult.res.lastPayment)}`
                                : `${calcMonths} платежей поровну`}
                              {" · без процентов и штрафов"}
                            </div>
                          </div>

                          <dl className="grid grid-cols-2 gap-3 text-sm">
                            <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                              <dt className="muted text-xs">Итого</dt>
                              <dd className="mt-0.5 text-base font-bold tabular-nums text-[#0f241b] dark:text-white">
                                {formatRub(calcResult.res.total)}
                              </dd>
                            </div>
                            <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                              <dt className="muted text-xs">Наценка</dt>
                              <dd className="mt-0.5 text-base font-bold tabular-nums text-[#148f47] dark:text-emerald-300">
                                {formatRub(calcResult.res.markup)}
                              </dd>
                            </div>
                            <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                              <dt className="muted text-xs">В месяц</dt>
                              <dd className="mt-0.5 text-base font-bold tabular-nums text-[#0f241b] dark:text-white">
                                {formatRub(calcResult.res.monthly)}
                              </dd>
                            </div>
                            <div className="rounded-2xl bg-[#f1fcf5] p-3.5 dark:bg-emerald-950/35">
                              <dt className="muted text-xs">К доплате</dt>
                              <dd className="mt-0.5 text-base font-bold tabular-nums text-[#0f241b] dark:text-white">
                                {formatRub(calcResult.res.financed)}
                              </dd>
                            </div>
                          </dl>

                          <p className="muted text-xs">Наценка известна в день сделки и не растёт: ни процентов, ни штрафов.</p>
                        </div>
                      ) : (
                        <p className="text-sm text-rose-600">{calcResult.error}</p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Вкладка: Инструменты (ЧС, Экспорт, Бэкап, Очередь) */}
              {tab === "more" && (
                <div className="space-y-4">
                  <div>
                    <h1 className="text-2xl font-extrabold tracking-tight text-[#0f241b] dark:text-white">Инструменты</h1>
                    <p className="muted mt-0.5 text-sm">Чёрный список, экспорт и синхронизация</p>
                  </div>

                  {/* Экспорт и бэкап */}
                  <div id="offline-export" className="card scroll-mt-24 space-y-3">
                    <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Экспорт и резервное копирование</h2>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" onClick={handleExportCsv} disabled={!effectiveSnapshot} className="btn btn-sm">
                        Экспорт Excel (CSV)
                      </button>
                      <button type="button" onClick={handleQueueTelegramBackup} className="btn-sec btn-sm">
                        Бэкап в Telegram
                      </button>
                    </div>
                  </div>

                  {/* Чёрный список */}
                  <div id="offline-blacklist" className="card scroll-mt-24 space-y-3">
                    <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Чёрный список ({blacklistView.length})</h2>
                    <form onSubmit={handleSubmitBlacklist} className="grid gap-2.5 sm:grid-cols-3">
                      <input className="input" value={blName} onChange={(e) => setBlName(e.target.value)} placeholder="ФИО *" required />
                      <input className="input" value={blPhone} onChange={(e) => setBlPhone(e.target.value)} placeholder="Телефон *" required />
                      <input className="input" value={blReason} onChange={(e) => setBlReason(e.target.value)} placeholder="Причина" />
                      <button type="submit" className="btn btn-sm sm:col-span-3 sm:justify-self-start">
                        Добавить в ЧС
                      </button>
                    </form>
                    {blacklistView.length > 0 && (
                      <div className="space-y-2 pt-1">
                        {blacklistView.map((b) => (
                          <div key={b.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f5f8f6] px-3.5 py-2 text-xs dark:bg-[#0d1d16]">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#0f241b] dark:text-white">{b.fullName}</div>
                              <div className="muted">{b.phone}{b.reason ? ` · ${b.reason}` : ""}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Очередь синхронизации */}
                  <div id="offline-sync" className="card scroll-mt-24 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Очередь синхронизации ({queue.length})</h2>
                      {online && pendingOps.length > 0 && (
                        <button type="button" onClick={handleSyncNow} disabled={syncing} className="btn btn-sm">
                          {syncing ? "Синхронизация…" : "Синхронизировать"}
                        </button>
                      )}
                    </div>
                    {queue.length === 0 ? (
                      <p className="muted text-xs">Все операции синхронизированы с сервером.</p>
                    ) : (
                      <div className="space-y-2">
                        {queue.map((item) => (
                          <div key={item.opId} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-[#f5f8f6] px-3.5 py-2 text-xs dark:bg-[#0d1d16]">
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#0f241b] dark:text-white">{queueItemLabel(item)}</div>
                              {item.error && <div className="text-[11px] text-rose-600">{item.error}</div>}
                            </div>
                            <div className="flex items-center gap-1.5">
                              {item.status === "error" && (
                                <button type="button" onClick={() => handleRetryOp(item.opId)} className="btn-sec btn-sm rounded-full px-2.5">
                                  Повторить
                                </button>
                              )}
                              <button type="button" onClick={() => handleDeleteOp(item.opId)} className="btn-sec btn-sm rounded-full px-2.5 text-rose-600">
                                Удалить
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Безопасность */}
                  <div className="card space-y-2.5">
                    <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Безопасность устройства</h2>
                    <button type="button" onClick={handleClearCache} className="btn-sec btn-sm text-rose-600">
                      Очистить локальный кэш
                    </button>
                  </div>
                </div>
              )}
              </div>
            </main>

            {/* Нижнее меню — 100% точная копия онлайн-кабинета ГораСчёт */}
            <nav
              className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-white/60 bg-white/65 px-1 shadow-[0_10px_30px_rgba(13,33,24,0.12)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-emerald-300/15 dark:bg-[#0d1f17]/65"
              style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
            >
              <button
                type="button"
                aria-current={tab === "dashboard" ? "page" : undefined}
                onClick={() => openTab("dashboard")}
                className={bottomTabCls}
              >
                <span className="text-[18px] leading-none">◎︎</span>Главная
              </button>
              <button
                type="button"
                aria-current={tab === "clients" ? "page" : undefined}
                onClick={() => openTab("clients")}
                className={bottomTabCls}
              >
                <span className="flex h-[18px] items-center leading-none">
                  <UsersIcon className="h-[20px] w-[20px]" />
                </span>
                Клиенты
              </button>
              <button
                type="button"
                aria-current={tab === "payment" ? "page" : undefined}
                onClick={() => openTab("payment")}
                className="-mt-5 flex flex-col items-center"
              >
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-[0_8px_20px_rgba(25,185,101,0.45)] transition active:scale-90"
                  style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
                >
                  +
                </span>
                <span
                  className={
                    "mt-0.5 whitespace-nowrap text-[11px] " +
                    (tab === "payment"
                      ? "font-semibold text-[#148f47] dark:text-emerald-300"
                      : "font-medium text-[#567164] dark:text-emerald-100/65")
                  }
                >
                  Оплаты
                </span>
              </button>
              <button
                type="button"
                aria-current={tab === "contracts" ? "page" : undefined}
                onClick={() => openTab("contracts")}
                className={bottomTabCls}
              >
                <span className="text-[18px] leading-none">▤︎</span>Договоры
              </button>
              <button
                type="button"
                aria-current={tab === "debtors" ? "page" : undefined}
                onClick={() => openTab("debtors")}
                className={bottomTabCls}
              >
                <span className="text-[18px] leading-none">⚑︎</span>Должники
              </button>
            </nav>
          </div>
        </div>
      </div>
    </>
  );
}
