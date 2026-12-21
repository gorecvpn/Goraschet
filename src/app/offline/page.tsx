"use client";

import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { PwaLockGate } from "@/components/pwa/PwaLockGate";
import { UsersIcon } from "@/components/NavIcon";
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

type TabId = "debtors" | "contracts" | "clients" | "payment" | "calculator" | "more";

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
  const [tab, setTab] = useState<TabId>("debtors");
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

  return (
    <>
      <PwaLockGate />
      <div className="min-h-screen bg-[#f3f6f4] pb-28 dark:bg-[#081510]">
        {/* Верхняя шапка в стиле ГораСчёта */}
        <header
          className="no-print sticky top-0 z-40 px-3 pt-2.5"
          style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
        >
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 rounded-[22px] border border-white/65 bg-white/75 px-4 py-2.5 shadow-[0_6px_24px_rgba(15,45,30,0.08)] backdrop-blur-xl backdrop-saturate-150 dark:border-emerald-300/15 dark:bg-[#0d1f17]/75 dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
            <div className="flex min-w-0 items-center gap-2.5">
              <img src="/icon.svg" alt="" className="h-8 w-8 shrink-0 rounded-xl" />
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-[#0f241b] dark:text-white">
                  {effectiveSnapshot?.orgName || "ГораСчёт"} · Офлайн
                </div>
                <div className="flex items-center gap-1.5 text-[11px] text-[#4a6659] dark:text-emerald-200/70">
                  <span className={"h-2 w-2 rounded-full " + (online ? "bg-emerald-500" : "bg-amber-500")} />
                  <span>{online ? "Онлайн" : "Нет интернета (авиарежим)"}</span>
                  <span>·</span>
                  <span>Снимок: {formatSyncTimestamp(effectiveSnapshot?.syncedAt)}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {online && (
                <Link href="/dashboard" className="btn-secondary text-xs">
                  В кабинет
                </Link>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-4xl space-y-4 px-4 pt-4">
          {/* Сводные карточки */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="card !p-3.5">
              <div className="text-[11px] font-medium text-[#567164] dark:text-emerald-200/65">Просрочки</div>
              <div className="mt-1 text-lg font-extrabold text-rose-600 dark:text-rose-400">{debtors.length}</div>
            </div>
            <div className="card !p-3.5">
              <div className="text-[11px] font-medium text-[#567164] dark:text-emerald-200/65">Договоры</div>
              <div className="mt-1 text-lg font-extrabold text-[#0f241b] dark:text-white">{contractsView.length}</div>
            </div>
            <div className="card !p-3.5">
              <div className="text-[11px] font-medium text-[#567164] dark:text-emerald-200/65">Клиенты</div>
              <div className="mt-1 text-lg font-extrabold text-[#0f241b] dark:text-white">{clientsView.length}</div>
            </div>
            <div className="card !p-3.5">
              <div className="text-[11px] font-medium text-[#567164] dark:text-emerald-200/65">В очереди</div>
              <div className="mt-1 text-lg font-extrabold text-emerald-700 dark:text-emerald-300">
                {pendingOps.length}
                {errorOps.length > 0 && (
                  <span className="ml-1 text-xs text-rose-600">({errorOps.length} ош.)</span>
                )}
              </div>
            </div>
          </div>

          {/* Панель синхронизации */}
          <div className="flex flex-wrap items-center gap-2">
            {online && pendingOps.length > 0 && (
              <button type="button" onClick={handleSyncNow} disabled={syncing} className="btn text-xs">
                {syncing ? "Синхронизация…" : `Синхронизировать сейчас (${pendingOps.length})`}
              </button>
            )}
            {online && (
              <button type="button" onClick={handleRefreshSnapshot} disabled={refreshing} className="btn-secondary text-xs">
                {refreshing ? "Обновляем…" : "Обновить данные"}
              </button>
            )}
            <button type="button" onClick={handleExportCsv} disabled={!effectiveSnapshot} className="btn-secondary text-xs">
              Экспорт Excel (CSV)
            </button>
          </div>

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

          {/* Прокручиваемые вкладки */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                { id: "debtors", label: `Должники (${debtors.length})` },
                { id: "contracts", label: "Договоры" },
                { id: "clients", label: "Клиенты" },
                { id: "payment", label: "Оплаты и кассы" },
                { id: "calculator", label: "Калькулятор" },
                { id: "more", label: pendingOps.length + errorOps.length > 0 ? `Ещё (${pendingOps.length + errorOps.length})` : "Ещё" },
              ] as { id: TabId; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setTab(t.id);
                  setNotice(null);
                }}
                className={
                  "shrink-0 rounded-full px-3.5 py-2 text-xs font-semibold transition " +
                  (tab === t.id
                    ? "bg-emerald-600 text-white shadow-sm"
                    : "bg-white text-[#234335] hover:bg-emerald-50 dark:bg-[#10261d] dark:text-emerald-100/80")
                }
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* Поиск для списков */}
          {(tab === "debtors" || tab === "contracts" || tab === "clients") && (
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по ФИО, телефону, товару или № договора…"
              className="input"
            />
          )}

          {/* Вкладка: Должники */}
          {tab === "debtors" && (
            <div className="space-y-2.5">
              {filteredDebtors.length === 0 ? (
                <div className="card text-center text-sm text-[#567164] dark:text-emerald-200/70">
                  {effectiveSnapshot ? "Просроченных договоров нет" : "Нет локального снимка — откройте приложение с интернетом"}
                </div>
              ) : (
                filteredDebtors.map((c) => (
                  <div key={c.id} className="card !p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0f241b] dark:text-white">
                          {c.clientName}{" "}
                          <span className="text-xs font-normal text-[#567164] dark:text-emerald-200/65">
                            №{prefix}{c.number}
                          </span>
                        </div>
                        <div className="text-xs text-[#4a6659] dark:text-emerald-200/75">
                          {c.productName} · {c.clientPhone}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-rose-100 px-2.5 py-0.5 text-[11px] font-bold text-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                        {c.daysOverdue} дн.
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div>
                        Просрочка: <strong className="text-rose-600 dark:text-rose-400">{formatRub(c.overdueAmount)}</strong>
                        {" · "}Остаток: <strong>{formatRub(c.remainingAmount)}</strong>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleQueueWhatsappReminder(c)}
                          className="btn-secondary !px-3 !py-1.5 text-xs"
                        >
                          WhatsApp (в очередь)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSelectForPayment(c)}
                          className="btn !px-3 !py-1.5 text-xs"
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
            <div className="space-y-3">
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setShowContractForm((v) => !v)}
                  className="btn text-xs"
                >
                  {showContractForm ? "Скрыть форму" : "+ Новый договор (офлайн)"}
                </button>
              </div>

              {showContractForm && (
                <form onSubmit={handleSubmitCreateContract} className="card space-y-3">
                  <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Новый договор мурабахи (офлайн)</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">Клиент</label>
                      <select
                        value={ctClientId}
                        onChange={(e) => setCtClientId(e.target.value)}
                        className="input"
                        required
                      >
                        <option value="">Выберите клиента…</option>
                        {clientsView.map((cl) => (
                          <option key={cl.id} value={cl.id}>
                            {cl.fullName} ({cl.phone}){cl.id.startsWith("local-") ? " [новый офлайн]" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Товар</label>
                      <input
                        type="text"
                        value={ctProduct}
                        onChange={(e) => setCtProduct(e.target.value)}
                        placeholder="iPhone 16 Pro / Холодильник…"
                        className="input"
                        required
                      />
                    </div>
                    <div>
                      <label className="label">Цена товара (₽)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ctPrice}
                        onChange={(e) => setCtPrice(e.target.value)}
                        className="input"
                        required
                      />
                    </div>
                    <div>
                      <label className="label">Первый взнос (₽)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ctDown}
                        onChange={(e) => setCtDown(e.target.value)}
                        className="input"
                      />
                    </div>
                    <div>
                      <label className="label">Наценка (%)</label>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={ctMarkupPct}
                        onChange={(e) => setCtMarkupPct(e.target.value)}
                        className="input"
                      />
                    </div>
                    <div>
                      <label className="label">Срок (месяцев)</label>
                      <input
                        type="number"
                        min={1}
                        max={120}
                        value={ctMonths}
                        onChange={(e) => setCtMonths(e.target.value)}
                        className="input"
                        required
                      />
                    </div>
                    <div>
                      <label className="label">База наценки</label>
                      <select value={ctBase} onChange={(e) => setCtBase(e.target.value as MarkupBaseT)} className="input">
                        <option value="REMAINDER">От остатка</option>
                        <option value="PRICE">От цены товара</option>
                      </select>
                    </div>
                    <div>
                      <label className="label">Дата договора</label>
                      <input type="date" value={ctStartDate} onChange={(e) => setCtStartDate(e.target.value)} className="input" required />
                    </div>
                    <div>
                      <label className="label">Касса (если есть первый взнос)</label>
                      <select value={ctCashboxId} onChange={(e) => setCtCashboxId(e.target.value)} className="input">
                        {cashboxesView.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.name} ({formatRub(b.balance)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="label">Примечание</label>
                      <input type="text" value={ctNote} onChange={(e) => setCtNote(e.target.value)} className="input" />
                    </div>
                  </div>
                  {"res" in contractPreview && contractPreview.res && (
                    <div className="grid grid-cols-3 gap-2 rounded-2xl bg-emerald-50/80 p-3 text-xs dark:bg-emerald-950/40">
                      <div>
                        <div className="text-[#567164]">Итого</div>
                        <div className="font-bold text-[#0f241b] dark:text-white">{formatRub(contractPreview.res.total)}</div>
                      </div>
                      <div>
                        <div className="text-[#567164]">Наценка</div>
                        <div className="font-bold text-emerald-700 dark:text-emerald-300">{formatRub(contractPreview.res.markup)}</div>
                      </div>
                      <div>
                        <div className="text-[#567164]">В месяц</div>
                        <div className="font-bold text-[#0f241b] dark:text-white">{formatRub(contractPreview.res.monthly)}</div>
                      </div>
                    </div>
                  )}
                  <button type="submit" className="btn w-full justify-center">
                    Сохранить договор офлайн
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {filteredContracts.map((c) => (
                  <div key={c.id} className="card !p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-bold text-[#0f241b] dark:text-white">
                          №{prefix}{c.number} · {c.clientName}
                          {c.id.startsWith("local-") && (
                            <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                              в очереди
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-[#4a6659] dark:text-emerald-200/75">
                          {c.productName} · {c.clientPhone}
                        </div>
                      </div>
                      <span
                        className={
                          "shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold " +
                          (c.status === "CLOSED"
                            ? "bg-emerald-100 text-emerald-800"
                            : c.isOverdue
                              ? "bg-rose-100 text-rose-800"
                              : "bg-emerald-50 text-emerald-800")
                        }
                      >
                        {c.status === "CLOSED" ? "Закрыт" : c.isOverdue ? `Просрочка ${c.daysOverdue} дн.` : "Активный"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <div className="text-[#355346] dark:text-emerald-100/80">
                        Итого: <strong>{formatRub(c.totalAmount)}</strong> · Остаток:{" "}
                        <strong>{formatRub(c.remainingAmount)}</strong>
                        {c.nextDueDate ? ` · След.: ${formatIsoDateRu(c.nextDueDate)}` : ""}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handlePrintContract(c)}
                          className="btn-secondary !px-3 !py-1.5 text-xs"
                        >
                          PDF / Печать
                        </button>
                        {c.status === "ACTIVE" && c.remainingAmount > 0 && (
                          <button
                            type="button"
                            onClick={() => handleSelectForPayment(c)}
                            className="btn !px-3 !py-1.5 text-xs"
                          >
                            Оплатить
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Вкладка: Клиенты */}
          {tab === "clients" && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <button type="button" onClick={() => setShowClientForm((v) => !v)} className="btn text-xs">
                  {showClientForm ? "Скрыть форму" : "+ Новый клиент (офлайн)"}
                </button>
              </div>

              {showClientForm && (
                <form onSubmit={handleSubmitCreateClient} className="card space-y-3">
                  <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Новый клиент (офлайн)</h2>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="label">ФИО</label>
                      <input type="text" value={clFullName} onChange={(e) => setClFullName(e.target.value)} className="input" required />
                    </div>
                    <div>
                      <label className="label">Телефон</label>
                      <input type="tel" value={clPhone} onChange={(e) => setClPhone(e.target.value)} placeholder="+7 999 000-00-00" className="input" required />
                    </div>
                    <div>
                      <label className="label">Адрес (необязательно)</label>
                      <input type="text" value={clAddress} onChange={(e) => setClAddress(e.target.value)} className="input" />
                    </div>
                    <div>
                      <label className="label">Заметка (необязательно)</label>
                      <input type="text" value={clNote} onChange={(e) => setClNote(e.target.value)} className="input" />
                    </div>
                  </div>
                  <button type="submit" className="btn w-full justify-center">
                    Сохранить клиента офлайн
                  </button>
                </form>
              )}

              <div className="space-y-2.5">
                {filteredClients.map((cl) => (
                  <div key={cl.id} className="card !p-4">
                    {editingClientId === cl.id ? (
                      <form onSubmit={handleSubmitEditClient} className="space-y-2.5">
                        <div className="grid gap-2.5 sm:grid-cols-2">
                          <input type="text" value={editClName} onChange={(e) => setEditClName(e.target.value)} className="input" placeholder="ФИО" required />
                          <input type="tel" value={editClPhone} onChange={(e) => setEditClPhone(e.target.value)} className="input" placeholder="Телефон" required />
                          <input type="text" value={editClAddress} onChange={(e) => setEditClAddress(e.target.value)} className="input" placeholder="Адрес" />
                          <input type="text" value={editClNote} onChange={(e) => setEditClNote(e.target.value)} className="input" placeholder="Заметка" />
                        </div>
                        <div className="flex gap-2">
                          <button type="submit" className="btn text-xs">Сохранить</button>
                          <button type="button" onClick={() => setEditingClientId(null)} className="btn-secondary text-xs">Отмена</button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[#0f241b] dark:text-white">
                            {cl.fullName}
                            {cl.id.startsWith("local-") && (
                              <span className="ml-1.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                                в очереди
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-[#4a6659] dark:text-emerald-200/75">{cl.phone}</div>
                          {cl.address && <div className="mt-0.5 text-xs text-[#567164]">{cl.address}</div>}
                          {cl.note && <div className="mt-0.5 text-xs italic text-[#567164]">{cl.note}</div>}
                        </div>
                        <button type="button" onClick={() => startEditClient(cl)} className="btn-secondary !px-3 !py-1.5 text-xs">
                          Изменить
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Вкладка: Оплаты и кассы */}
          {tab === "payment" && (
            <div className="space-y-4">
              {/* Кассы */}
              <div className="card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Кассы</h2>
                  <button type="button" onClick={() => setShowCashTxForm((v) => !v)} className="btn-secondary !px-3 !py-1.5 text-xs">
                    {showCashTxForm ? "Скрыть" : "+ Приход / Расход"}
                  </button>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  {cashboxesView.map((b) => (
                    <div key={b.id} className="rounded-2xl bg-emerald-50/70 p-3 dark:bg-emerald-950/35">
                      <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">{b.name}</div>
                      <div className="mt-0.5 text-base font-extrabold text-[#0f241b] dark:text-white">{formatRub(b.balance)}</div>
                    </div>
                  ))}
                </div>

                {showCashTxForm && (
                  <form onSubmit={handleSubmitCashboxTx} className="space-y-3 border-t border-emerald-900/10 pt-3">
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Тип операции</label>
                        <select value={txDirection} onChange={(e) => setTxDirection(e.target.value as "IN" | "OUT")} className="input">
                          <option value="OUT">Расход из кассы</option>
                          <option value="IN">Приход / внесение (владелец)</option>
                        </select>
                      </div>
                      <div>
                        <label className="label">Касса</label>
                        <select value={txCashboxId} onChange={(e) => setTxCashboxId(e.target.value)} className="input" required>
                          {cashboxesView.map((b) => (
                            <option key={b.id} value={b.id}>{b.name}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">Сумма (₽)</label>
                        <input type="text" inputMode="decimal" value={txAmountRub} onChange={(e) => setTxAmountRub(e.target.value)} className="input" required />
                      </div>
                      <div>
                        <label className="label">Дата</label>
                        <input type="date" value={txDate} onChange={(e) => setTxDate(e.target.value)} className="input" required />
                      </div>
                    </div>
                    <div>
                      <label className="label">Комментарий</label>
                      <input type="text" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Аренда / пополнение…" className="input" />
                    </div>
                    <button type="submit" className="btn w-full justify-center">
                      Сохранить операцию по кассе
                    </button>
                  </form>
                )}
              </div>

              {/* Приём оплаты по договору */}
              <div className="card space-y-4">
                <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Принять оплату по договору</h2>
                {effectiveSnapshot && !effectiveSnapshot.canTakePayments ? (
                  <p className="text-xs text-[#567164]">У вашей роли нет прав на приём оплат.</p>
                ) : (
                  <form onSubmit={handleSubmitOfflinePayment} className="space-y-3">
                    <div>
                      <label className="label">Договор</label>
                      <select value={payContractId} onChange={(e) => setPayContractId(e.target.value)} className="input" required>
                        <option value="">Выберите договор…</option>
                        {activeContracts.map((c) => (
                          <option key={c.id} value={c.id}>
                            №{prefix}{c.number} · {c.clientName} · {c.productName} (остаток {formatRub(c.remainingAmount)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Касса</label>
                        <select value={payCashboxId} onChange={(e) => setPayCashboxId(e.target.value)} className="input" required>
                          {cashboxesView.map((b) => (
                            <option key={b.id} value={b.id}>{b.name} ({formatRub(b.balance)})</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="label">Сумма оплаты (₽)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={payAmountRub}
                          onChange={(e) => setPayAmountRub(e.target.value)}
                          placeholder="5000"
                          className="input"
                          required
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div>
                        <label className="label">Дата оплаты</label>
                        <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} className="input" required />
                      </div>
                      <div>
                        <label className="label">Комментарий</label>
                        <input type="text" value={payComment} onChange={(e) => setPayComment(e.target.value)} placeholder="Наличные / перевод" className="input" maxLength={500} />
                      </div>
                    </div>
                    <button type="submit" className="btn w-full justify-center">
                      Сохранить оплату в очередь
                    </button>
                  </form>
                )}
              </div>

              {/* Последние оплаты */}
              {recentPaymentsView.length > 0 && (
                <div className="card space-y-2.5">
                  <h3 className="text-sm font-bold text-[#0f241b] dark:text-white">Последние оплаты</h3>
                  <div className="divide-y divide-emerald-900/10 text-xs">
                    {recentPaymentsView.slice(0, 15).map((p) => (
                      <div key={p.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-[#0f241b] dark:text-white">
                            №{prefix}{p.contractNumber} · {p.clientName}
                          </div>
                          <div className="text-[11px] text-[#567164]">
                            {formatIsoDateRu(p.date)}{p.cashboxName ? ` · ${p.cashboxName}` : ""}
                          </div>
                        </div>
                        <div className="shrink-0 font-bold text-emerald-700 dark:text-emerald-300">+{formatRub(p.amount)}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Последние операции по кассе */}
              {cashTxsView.length > 0 && (
                <div className="card space-y-2.5">
                  <h3 className="text-sm font-bold text-[#0f241b] dark:text-white">Последние движения по кассам</h3>
                  <div className="divide-y divide-emerald-900/10 text-xs">
                    {cashTxsView.slice(0, 15).map((t) => (
                      <div key={t.id} className="flex items-center justify-between gap-2 py-2">
                        <div className="min-w-0">
                          <div className="truncate font-medium text-[#0f241b] dark:text-white">{t.note || t.type}</div>
                          <div className="text-[11px] text-[#567164]">{formatIsoDateRu(t.date)}</div>
                        </div>
                        <div className={"shrink-0 font-bold " + (t.amount >= 0 ? "text-emerald-700" : "text-rose-600")}>
                          {t.amount >= 0 ? "+" : ""}{formatRub(t.amount)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Вкладка: Калькулятор (мурабаха, 100% офлайн) */}
          {tab === "calculator" && (
            <div className="card space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Калькулятор рассрочки</h2>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCalcBase("REMAINDER")}
                    className={
                      "rounded-full px-3 py-1 text-xs font-semibold transition " +
                      (calcBase === "REMAINDER"
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200")
                    }
                  >
                    от остатка
                  </button>
                  <button
                    type="button"
                    onClick={() => setCalcBase("PRICE")}
                    className={
                      "rounded-full px-3 py-1 text-xs font-semibold transition " +
                      (calcBase === "PRICE"
                        ? "bg-emerald-600 text-white"
                        : "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200")
                    }
                  >
                    от цены
                  </button>
                  <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-900 dark:bg-emerald-900/40 dark:text-emerald-200">
                    за весь срок
                  </span>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="label">Цена товара (₽)</label>
                  <input type="text" inputMode="decimal" value={calcPrice} onChange={(e) => setCalcPrice(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Первый взнос (₽)</label>
                  <input type="text" inputMode="decimal" value={calcDown} onChange={(e) => setCalcDown(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Наценка (%)</label>
                  <input type="text" inputMode="decimal" value={calcMarkupPct} onChange={(e) => setCalcMarkupPct(e.target.value)} className="input" />
                </div>
                <div>
                  <label className="label">Срок (месяцев)</label>
                  <input type="number" min={1} max={120} value={calcMonths} onChange={(e) => setCalcMonths(e.target.value)} className="input" />
                </div>
              </div>

              {"error" in calcResult ? (
                <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                  {calcResult.error}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid gap-3 rounded-2xl bg-emerald-50/70 p-4 sm:grid-cols-3 dark:bg-emerald-950/35">
                    <div>
                      <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Итоговая сумма</div>
                      <div className="mt-1 text-lg font-bold text-[#0f241b] dark:text-white">{formatRub(calcResult.res.total)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Наценка</div>
                      <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">{formatRub(calcResult.res.markup)}</div>
                    </div>
                    <div>
                      <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Ежемесячный платёж</div>
                      <div className="mt-1 text-lg font-bold text-[#0f241b] dark:text-white">{formatRub(calcResult.res.monthly)}</div>
                      {calcResult.res.lastPayment !== calcResult.res.monthly && (
                        <div className="mt-0.5 text-[11px] text-[#567164] dark:text-emerald-200/65">
                          Последний: {formatRub(calcResult.res.lastPayment)}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCtPrice(calcPrice);
                      setCtDown(calcDown);
                      setCtMarkupPct(calcMarkupPct);
                      setCtMonths(calcMonths);
                      setCtBase(calcBase);
                      setShowContractForm(true);
                      setTab("contracts");
                    }}
                    className="btn w-full justify-center text-xs"
                  >
                    Оформить договор с этими параметрами
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Вкладка: Ещё (ЧС, Экспорт, Бэкап Telegram, Очередь, Очистка кэша) */}
          {tab === "more" && (
            <div className="space-y-4">
              {/* Быстрые офлайн-инструменты */}
              <div className="card space-y-3">
                <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Экспорт и резервное копирование</h2>
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={handleExportCsv} disabled={!effectiveSnapshot} className="btn text-xs">
                    Скачать Excel (CSV) офлайн
                  </button>
                  <button type="button" onClick={handleQueueTelegramBackup} className="btn-secondary text-xs">
                    Отправить бэкап в Telegram (в очередь)
                  </button>
                </div>
                <p className="text-[11px] text-[#567164] dark:text-emerald-200/70">
                  CSV-выгрузка создаётся полностью на устройстве без интернета. Бэкап в Telegram и напоминания WhatsApp отправляются автоматически, как только появится сеть.
                </p>
              </div>

              {/* Чёрный список (ЧС) */}
              <div className="card space-y-3">
                <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Чёрный список ({blacklistView.length})</h2>
                <form onSubmit={handleSubmitBlacklist} className="grid gap-2.5 sm:grid-cols-3">
                  <input type="text" value={blName} onChange={(e) => setBlName(e.target.value)} placeholder="ФИО" className="input" />
                  <input type="tel" value={blPhone} onChange={(e) => setBlPhone(e.target.value)} placeholder="Телефон *" className="input" required />
                  <input type="text" value={blReason} onChange={(e) => setBlReason(e.target.value)} placeholder="Причина *" className="input" required />
                  <button type="submit" className="btn sm:col-span-3 justify-center text-xs">
                    Добавить в ЧС (офлайн)
                  </button>
                </form>
                {blacklistView.length > 0 && (
                  <div className="divide-y divide-emerald-900/10 text-xs">
                    {blacklistView.slice(0, 30).map((b) => (
                      <div key={b.id} className="py-2">
                        <div className="font-semibold text-[#0f241b] dark:text-white">
                          {b.fullName || "Без ФИО"} · {b.phone || "—"}
                        </div>
                        <div className="text-[#567164]">{b.reason}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Локальная очередь операций */}
              <div className="card space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Очередь синхронизации ({queue.length})</h2>
                  {online && pendingOps.length > 0 && (
                    <button type="button" onClick={handleSyncNow} disabled={syncing} className="btn !px-3 !py-1.5 text-xs">
                      {syncing ? "Отправка…" : "Отправить"}
                    </button>
                  )}
                </div>
                {queue.length === 0 ? (
                  <p className="text-xs text-[#567164]">Очередь пуста — все действия синхронизированы.</p>
                ) : (
                  <div className="space-y-2">
                    {queue.map((item) => (
                      <div
                        key={item.opId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-900/10 bg-white/80 p-3 text-xs dark:bg-[#0e221a]"
                      >
                        <div className="min-w-0">
                          <div className="font-semibold text-[#0f241b] dark:text-white">{queueItemLabel(item)}</div>
                          <div className="text-[11px] text-[#567164]">
                            {formatSyncTimestamp(item.createdAt)} ·{" "}
                            <span className={item.status === "error" ? "font-semibold text-rose-600" : "text-emerald-700"}>
                              {item.status === "error" ? `Ошибка: ${item.error || "сбой"}` : "Ожидает отправки"}
                            </span>
                          </div>
                        </div>
                        <div className="flex gap-1.5">
                          {item.status === "error" && (
                            <button type="button" onClick={() => handleRetryOp(item.opId)} className="btn-secondary !px-2.5 !py-1 text-[11px]">
                              Повторить
                            </button>
                          )}
                          <button type="button" onClick={() => handleDeleteOp(item.opId)} className="btn-secondary !px-2.5 !py-1 text-[11px] text-rose-600">
                            Удалить
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Очистка кэша */}
              <div className="card space-y-2">
                <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">Безопасность устройства</h2>
                <p className="text-xs text-[#567164]">
                  При выходе из аккаунта кэш стирается автоматически. Вы также можете очистить его вручную прямо сейчас.
                </p>
                <button type="button" onClick={handleClearCache} className="btn-secondary text-xs text-rose-600">
                  Очистить кэш на телефоне
                </button>
              </div>
            </div>
          )}
        </main>

        {/* Нижнее меню как в кабинете ГораСчёта — переключает вкладки офлайн-режима */}
        <nav
          aria-label="Офлайн-навигация"
          className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-white/60 bg-white/65 px-1 shadow-[0_10px_30px_rgba(13,33,24,0.12)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-emerald-300/15 dark:bg-[#0d1f17]/65"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          {(
            [
              { id: "debtors", label: "Главная", icon: <span className="text-[18px] leading-none">◎︎</span> },
              {
                id: "clients",
                label: "Клиенты",
                icon: (
                  <span className="flex h-[18px] items-center leading-none">
                    <UsersIcon className="h-[20px] w-[20px]" />
                  </span>
                ),
              },
              { id: "payment", label: "Оплаты", icon: null },
              { id: "contracts", label: "Договоры", icon: <span className="text-[18px] leading-none">▤︎</span> },
              { id: "debtors", label: "Должники", icon: <span className="text-[18px] leading-none">⚑︎</span> },
            ] as { id: TabId; label: string; icon: ReactNode }[]
          ).map((item) =>
            item.id === "payment" ? (
              <button
                key={item.id}
                type="button"
                aria-current={tab === "payment" ? "page" : undefined}
                onClick={() => {
                  setTab("payment");
                  setNotice(null);
                  triggerHaptic();
                }}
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
            ) : (
              <button
                key={item.id}
                type="button"
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => {
                  setTab(item.id);
                  setNotice(null);
                  triggerHaptic();
                }}
                className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium whitespace-nowrap text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300"
              >
                {item.icon}
                {item.label}
              </button>
            ),
          )}
        </nav>
      </div>
    </>
  );
}
