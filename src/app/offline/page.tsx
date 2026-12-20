"use client";

import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { PwaLockGate } from "@/components/pwa/PwaLockGate";
import {
  clearOfflineData,
  enqueueOfflinePayment,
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
  applyPendingPaymentsToCashboxes,
  applyPendingPaymentsToContracts,
  createOfflinePaymentOp,
  isInstalledPwa,
  reconcileSyncResults,
  type OfflineContract,
  type OfflineQueueItem,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";
import { calcContract, formatRub, parsePercentBp, parseRub, type MarkupBaseT } from "@/lib/money";

type TabId = "debtors" | "contracts" | "clients" | "payment" | "calculator";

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
      setPayCashboxId((prev) => (prev && snap.cashboxes.some((b) => b.id === prev) ? prev : snap.cashboxes[0].id));
    }
  }, []);

  useEffect(() => {
    const installed = isInstalledPwa();
    setIsPwa(installed);
    setPwaChecked(true);
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);

    if (!installed) return;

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

  const contractsWithPending = useMemo(
    () => applyPendingPaymentsToContracts(snapshot?.contracts ?? [], queue),
    [snapshot, queue],
  );
  const cashboxesWithPending = useMemo(
    () => applyPendingPaymentsToCashboxes(snapshot?.cashboxes ?? [], queue),
    [snapshot, queue],
  );

  const qNorm = search.trim().toLowerCase();
  const filteredDebtors = useMemo(
    () =>
      contractsWithPending
        .filter((c) => c.status === "ACTIVE" && c.isOverdue)
        .filter(
          (c) =>
            !qNorm ||
            c.clientName.toLowerCase().includes(qNorm) ||
            c.clientPhone.toLowerCase().includes(qNorm) ||
            String(c.number).includes(qNorm) ||
            c.productName.toLowerCase().includes(qNorm),
        )
        .sort((a, b) => b.daysOverdue - a.daysOverdue),
    [contractsWithPending, qNorm],
  );

  const filteredContracts = useMemo(
    () =>
      contractsWithPending.filter(
        (c) =>
          !qNorm ||
          c.clientName.toLowerCase().includes(qNorm) ||
          c.clientPhone.toLowerCase().includes(qNorm) ||
          String(c.number).includes(qNorm) ||
          c.productName.toLowerCase().includes(qNorm),
      ),
    [contractsWithPending, qNorm],
  );

  const activeContracts = useMemo(
    () => contractsWithPending.filter((c) => c.status === "ACTIVE" && c.remainingAmount > 0),
    [contractsWithPending],
  );

  const filteredActiveForPay = useMemo(
    () =>
      activeContracts.filter(
        (c) =>
          !qNorm ||
          c.clientName.toLowerCase().includes(qNorm) ||
          c.clientPhone.toLowerCase().includes(qNorm) ||
          String(c.number).includes(qNorm) ||
          c.productName.toLowerCase().includes(qNorm),
      ),
    [activeContracts, qNorm],
  );

  const filteredClients = useMemo(
    () =>
      (snapshot?.clients ?? []).filter(
        (c) =>
          !qNorm ||
          c.fullName.toLowerCase().includes(qNorm) ||
          c.phone.toLowerCase().includes(qNorm),
      ),
    [snapshot, qNorm],
  );

  const selectedContract: OfflineContract | undefined = useMemo(
    () => activeContracts.find((c) => c.id === payContractId),
    [activeContracts, payContractId],
  );

  const calcResult = useMemo(() => {
    try {
      const price = parseRub(calcPrice);
      const downPayment = parseRub(calcDown || "0");
      const markupBp = parsePercentBp(calcMarkupPct || "0");
      const termMonths = parseInt(calcMonths, 10);
      if (!Number.isFinite(termMonths) || termMonths < 1) return { error: "Укажите срок от 1 до 120 месяцев" };
      const res = calcContract({
        price,
        downPayment,
        termMonths,
        markupBp,
        period: "TERM",
        base: calcBase,
        roundTo: 100,
      });
      return { res };
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Проверьте параметры расчёта" };
    }
  }, [calcPrice, calcDown, calcMarkupPct, calcMonths, calcBase]);

  const handleRefreshSnapshot = useCallback(async () => {
    if (!online) return;
    setRefreshing(true);
    setNotice(null);
    try {
      const res = await fetch("/api/offline/snapshot", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) throw new Error(res.status === 401 ? "Сессия истекла — войдите снова" : "Не удалось обновить базу");
      const data = (await res.json()) as OfflineSnapshot;
      await saveOfflineSnapshot(data);
      await reloadLocal();
      setNotice({ kind: "ok", text: "Локальная база обновлена." });
    } catch (e) {
      setNotice({ kind: "err", text: e instanceof Error ? e.message : "Ошибка обновления базы" });
    } finally {
      setRefreshing(false);
    }
  }, [online, reloadLocal]);

  const handleSyncNow = useCallback(async () => {
    if (!online) {
      setNotice({ kind: "err", text: "Нет подключения к интернету." });
      return;
    }
    const pending = queue.filter((i) => i.status === "pending");
    if (pending.length === 0) {
      setNotice({ kind: "ok", text: "Очередь синхронизации пуста." });
      return;
    }
    setSyncing(true);
    setNotice(null);
    try {
      const locked = await withCrossTabSyncLock(async () => {
      const res = await fetch("/api/offline/sync", {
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
      });
      if (!res.ok) {
        const errBody = (await res.json().catch(() => null)) as { error?: string } | null;
        throw new Error(errBody?.error || `Ошибка синхронизации (HTTP ${res.status})`);
      }
      const data = (await res.json()) as { results?: OfflineSyncResultItem[] };
      const summary = reconcileSyncResults(pending, data.results ?? []);
      if (summary.removedOpIds.length > 0) {
        await removeOfflineOps(summary.removedOpIds);
      }
      for (const item of summary.remainingQueue) {
        if (item.status === "error") {
          await markOfflineOpError(item.opId, item.error || "Ошибка синхронизации");
        }
      }
      if (summary.appliedCount > 0 || summary.duplicateCount > 0) {
        const snapRes = await fetch("/api/offline/snapshot", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
        if (snapRes && snapRes.ok) {
          const snapData = (await snapRes.json()) as OfflineSnapshot;
          await saveOfflineSnapshot(snapData);
        }
      }
      await reloadLocal();
      return summary;
      });
      if (!locked) {
        setNotice({ kind: "ok", text: "Синхронизация уже выполняется в другом окне." });
        return;
      }
      const summary = locked;
      if (summary.errorCount > 0) {
        setNotice({
          kind: "err",
          text: `Проведено: ${summary.appliedCount}, дублей: ${summary.duplicateCount}, ошибок: ${summary.errorCount}.`,
        });
      } else {
        setNotice({
          kind: "ok",
          text: `Синхронизация завершена: проведено ${summary.appliedCount}${summary.duplicateCount ? `, пропущено дублей: ${summary.duplicateCount}` : ""}.`,
        });
      }
    } catch (e) {
      setNotice({ kind: "err", text: e instanceof Error ? e.message : "Не удалось выполнить синхронизацию" });
    } finally {
      setSyncing(false);
    }
  }, [online, queue, reloadLocal]);

  const handleQueuePayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    if (!selectedContract) {
      setNotice({ kind: "err", text: "Выберите договор для приёма оплаты." });
      return;
    }
    try {
      const amount = parseRub(payAmountRub);
      if (amount <= 0) throw new Error("Введите сумму больше нуля");
      if (amount > selectedContract.remainingAmount) {
        throw new Error(`Сумма больше остатка по договору (${formatRub(selectedContract.remainingAmount)})`);
      }
      const box = cashboxesWithPending.find((b) => b.id === payCashboxId);
      const op = createOfflinePaymentOp({
        contractId: selectedContract.id,
        cashboxId: payCashboxId,
        amount,
        paidAt: payDate,
        comment: payComment,
        contractNumber: selectedContract.number,
        clientName: selectedContract.clientName,
        cashboxName: box?.name,
      });
      await enqueueOfflinePayment(op);
      playSuccessSound();
      triggerHaptic(15);
      void registerBackgroundSync();
      setPayAmountRub("");
      setPayComment("");
      await reloadLocal();
      setNotice({
        kind: "ok",
        text: "Оплата сохранена локально. Отправится на сервер автоматически, как появится интернет.",
      });
    } catch (err) {
      setNotice({ kind: "err", text: err instanceof Error ? err.message : "Ошибка сохранения оплаты" });
    }
  };

  const handleClearCache = async () => {
    if (queue.length > 0) {
      const ok = window.confirm(
        `В очереди есть несинхронизированные оплаты (${queue.length}). Удалить кэш и очередь на этом телефоне?`,
      );
      if (!ok) return;
    }
    await clearOfflineData();
    setSnapshot(null);
    setQueue([]);
    setPayContractId("");
    setNotice({ kind: "ok", text: "Локальный кэш на телефоне очищен." });
  };

  const openPaymentForContract = (c: OfflineContract) => {
    setPayContractId(c.id);
    const suggested = c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount || c.monthlyPayment || c.remainingAmount;
    if (suggested > 0) {
      setPayAmountRub((suggested / 100).toFixed(suggested % 100 === 0 ? 0 : 2));
    }
    setTab("payment");
    setNotice(null);
  };

  // До завершения клиентской проверки режима PWA показываем нейтральный каркас без чтения данных.
  if (!pwaChecked) {
    return (
      <div className="min-h-screen bg-[#f4f7f5] p-4 dark:bg-[#0b1511]">
        <div className="mx-auto max-w-xl pt-12 text-center text-sm text-[#567164]">Загрузка…</div>
      </div>
    );
  }

  // СТРОГИЙ ЗАПРЕТ В ОБЫЧНОМ БРАУЗЕРЕ: не читаем и не показываем кэш, объясняем как установить PWA.
  if (!isPwa) {
    return (
      <div className="min-h-screen bg-[#f4f7f5] px-4 py-10 dark:bg-[#0b1511]">
        <div className="mx-auto max-w-lg">
          <div className="mb-5 flex items-center justify-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl shadow-sm" />
            <span className="text-xl font-bold tracking-tight text-[#0d2118] dark:text-white">ГораСчёт</span>
          </div>
          <div className="card space-y-4 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-xl text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              📱
            </div>
            <h1 className="text-lg font-bold text-[#0f241b] dark:text-white">Офлайн-режим доступен только в PWA</h1>
            <p className="text-sm leading-relaxed text-[#4a6659] dark:text-emerald-100/75">
              Офлайн-режим работает только в установленном приложении (PWA). Добавьте ГораСчёт на главный экран телефона
              («Поделиться» → «На экран Домой» или «Установить приложение»), чтобы работать без интернета.
            </p>
            <div className="pt-2">
              <Link href="/dashboard" className="btn w-full justify-center">
                Вернуться на сайт
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pendingCount = queue.filter((i) => i.status === "pending").length;
  const errorCount = queue.filter((i) => i.status === "error").length;

  return (
    <>
    <PwaLockGate />
    <div className="min-h-screen bg-[#f4f7f5] pb-12 dark:bg-[#0b1511]">
      <header className="sticky top-0 z-30 border-b border-[#0f2d1e]/[0.07] bg-white/85 backdrop-blur-xl dark:border-emerald-400/12 dark:bg-[#101c17]/90">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl" />
            <div>
              <div className="text-base font-bold leading-none text-[#0d2118] dark:text-white">ГораСчёт · Офлайн</div>
              {snapshot?.orgName && (
                <div className="mt-0.5 text-[11px] text-[#567164] dark:text-emerald-100/60">{snapshot.orgName}</div>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold " +
                (online
                  ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
                  : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200")
              }
            >
              <span className={"h-2 w-2 rounded-full " + (online ? "bg-emerald-500" : "bg-amber-500")} />
              {online ? "В сети" : "Без интернета"}
            </span>
            {online && (
              <Link href="/dashboard" className="btn-sec btn-sm rounded-full">
                На главную
              </Link>
            )}
            <button
              type="button"
              onClick={handleClearCache}
              className="btn-sec btn-sm rounded-full text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
            >
              Очистить кэш на телефоне
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-4 px-4 pt-4">
        {/* Статус локальной базы и очереди */}
        <div className="card space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-[#567164] dark:text-emerald-100/65">
                База сохранена: <strong className="text-[#0f241b] dark:text-white">{formatSyncTimestamp(snapshot?.syncedAt)}</strong>
              </div>
              <div className="mt-1 flex flex-wrap gap-3 text-xs text-[#567164] dark:text-emerald-100/65">
                <span>Клиенты: {snapshot?.clients.length ?? 0}</span>
                <span>Договоры: {contractsWithPending.length}</span>
                <span>Должники: {filteredDebtors.length}</span>
                <span>
                  В очереди:{" "}
                  <strong className={pendingCount > 0 || errorCount > 0 ? "text-amber-700 dark:text-amber-300" : ""}>
                    {pendingCount}
                  </strong>
                  {errorCount > 0 ? ` (ошибок: ${errorCount})` : ""}
                </span>
              </div>
            </div>
            {online && (
              <div className="flex flex-wrap gap-2">
                {pendingCount > 0 && (
                  <button type="button" onClick={handleSyncNow} disabled={syncing} className="btn btn-sm">
                    {syncing ? "Синхронизация…" : `Синхронизировать сейчас (${pendingCount})`}
                  </button>
                )}
                <button type="button" onClick={handleRefreshSnapshot} disabled={refreshing} className="btn-sec btn-sm">
                  {refreshing ? "Обновление…" : "Обновить базу"}
                </button>
              </div>
            )}
          </div>

          {notice && (
            <div
              className={
                "rounded-2xl px-3.5 py-2.5 text-xs font-medium " +
                (notice.kind === "ok"
                  ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200"
                  : "bg-rose-50 text-rose-900 dark:bg-rose-950/50 dark:text-rose-200")
              }
            >
              {notice.text}
            </div>
          )}
        </div>

        {/* Очередь синхронизации */}
        {queue.length > 0 && (
          <div className="card space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#0f241b] dark:text-white">
                Очередь синхронизации ({queue.length})
              </h2>
            </div>
            <div className="space-y-2">
              {queue.map((op) => (
                <div
                  key={op.opId}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f8fbf9] px-3.5 py-2.5 text-xs dark:border-emerald-400/12 dark:bg-[#0d1814]"
                >
                  <div>
                    <div className="font-semibold text-[#0f241b] dark:text-white">
                      {formatRub(op.payload.amount)}
                      {op.meta?.contractNumber != null ? ` · Договор №${op.meta.contractNumber}` : ""}
                      {op.meta?.clientName ? ` — ${op.meta.clientName}` : ""}
                    </div>
                    <div className="mt-0.5 text-[#567164] dark:text-emerald-100/65">
                      Дата: {formatIsoDateRu(op.payload.paidAt)}
                      {op.meta?.cashboxName ? ` · Касса: ${op.meta.cashboxName}` : ""}
                      {op.payload.comment ? ` · ${op.payload.comment}` : ""}
                    </div>
                    {op.status === "error" && op.error && (
                      <div className="mt-1 font-medium text-rose-600 dark:text-rose-400">Ошибка: {op.error}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={
                        "rounded-full px-2.5 py-0.5 text-[11px] font-semibold " +
                        (op.status === "error"
                          ? "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200")
                      }
                    >
                      {op.status === "error" ? "Ошибка" : "Ожидает"}
                    </span>
                    {op.status === "error" && (
                      <>
                        <button
                          type="button"
                          onClick={async () => {
                            await resetOfflineOpToPending(op.opId);
                            await reloadLocal();
                          }}
                          className="btn-sec btn-sm"
                        >
                          Повторить
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await removeOfflineOps([op.opId]);
                            await reloadLocal();
                          }}
                          className="btn-sec btn-sm text-rose-700 dark:text-rose-300"
                        >
                          Удалить
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Вкладки */}
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              ["debtors", `Должники (${filteredDebtors.length})`],
              ["contracts", `Договоры (${filteredContracts.length})`],
              ["clients", `Клиенты (${filteredClients.length})`],
              ["payment", "Принять оплату"],
              ["calculator", "Калькулятор"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={
                "rounded-full px-4 py-2 text-xs font-semibold transition " +
                (tab === id
                  ? "bg-emerald-600 text-white shadow-sm"
                  : "border border-[#0f2d1e]/[0.08] bg-white text-[#355245] hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-[#121f1a] dark:text-emerald-100/80")
              }
            >
              {label}
            </button>
          ))}
        </div>

        {/* Поиск (для всех вкладок кроме калькулятора) */}
        {tab !== "calculator" && (
          <div>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Поиск по клиенту, телефону, номеру договора или товару…"
              className="input"
            />
          </div>
        )}

        {/* Вкладка: Должники */}
        {tab === "debtors" && (
          <div className="space-y-2.5">
            {!snapshot ? (
              <div className="card text-center text-sm text-[#567164]">
                Локальная база ещё не загружена. Подключите интернет и нажмите «Обновить базу».
              </div>
            ) : filteredDebtors.length === 0 ? (
              <div className="card text-center text-sm text-[#567164]">Просроченных договоров не найдено.</div>
            ) : (
              filteredDebtors.map((c) => (
                <div key={c.id} className="card flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0f241b] dark:text-white">{c.clientName}</span>
                      <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-800 dark:bg-rose-900/40 dark:text-rose-200">
                        Просрочка {c.daysOverdue} дн. · {formatRub(c.overdueAmount)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#567164] dark:text-emerald-100/65">
                      Договор №{c.number} · {c.productName} · {c.clientPhone}
                    </div>
                    <div className="mt-0.5 text-xs text-[#567164] dark:text-emerald-100/65">
                      Остаток: <strong className="text-[#0f241b] dark:text-white">{formatRub(c.remainingAmount)}</strong> из {formatRub(c.totalAmount)}
                    </div>
                  </div>
                  {snapshot.canTakePayments && (
                    <button type="button" onClick={() => openPaymentForContract(c)} className="btn btn-sm">
                      Принять оплату
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Вкладка: Договоры */}
        {tab === "contracts" && (
          <div className="space-y-2.5">
            {!snapshot ? (
              <div className="card text-center text-sm text-[#567164]">
                Локальная база ещё не загружена. Подключите интернет и нажмите «Обновить базу».
              </div>
            ) : filteredContracts.length === 0 ? (
              <div className="card text-center text-sm text-[#567164]">Договоров не найдено.</div>
            ) : (
              filteredContracts.map((c) => (
                <div key={c.id} className="card flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-[#0f241b] dark:text-white">
                        №{c.number} · {c.clientName}
                      </span>
                      <span
                        className={
                          "rounded-full px-2 py-0.5 text-[11px] font-semibold " +
                          (c.status === "CLOSED"
                            ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            : c.isOverdue
                              ? "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-200"
                              : "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300")
                        }
                      >
                        {c.status === "CLOSED" ? "Закрыт" : c.isOverdue ? `Просрочка ${c.daysOverdue} дн.` : "Активен"}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[#567164] dark:text-emerald-100/65">
                      {c.productName} · {c.clientPhone}
                    </div>
                    <div className="mt-0.5 text-xs text-[#567164] dark:text-emerald-100/65">
                      Оплачено {formatRub(c.paidAmount)} · Остаток:{" "}
                      <strong className="text-[#0f241b] dark:text-white">{formatRub(c.remainingAmount)}</strong>
                      {c.nextDueDate ? ` · Следующий: ${formatIsoDateRu(c.nextDueDate)} (${formatRub(c.nextDueAmount)})` : ""}
                    </div>
                  </div>
                  {snapshot.canTakePayments && c.status === "ACTIVE" && c.remainingAmount > 0 && (
                    <button type="button" onClick={() => openPaymentForContract(c)} className="btn btn-sm">
                      Принять оплату
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* Вкладка: Клиенты */}
        {tab === "clients" && (
          <div className="space-y-2">
            {!snapshot ? (
              <div className="card text-center text-sm text-[#567164]">
                Локальная база ещё не загружена. Подключите интернет и нажмите «Обновить базу».
              </div>
            ) : filteredClients.length === 0 ? (
              <div className="card text-center text-sm text-[#567164]">Клиентов не найдено.</div>
            ) : (
              filteredClients.map((cl) => (
                <div key={cl.id} className="card flex items-center justify-between gap-3 py-3.5">
                  <div>
                    <div className="font-semibold text-[#0f241b] dark:text-white">{cl.fullName}</div>
                    <div className="text-xs text-[#567164] dark:text-emerald-100/65">{cl.phone}</div>
                  </div>
                  <a href={`tel:${cl.phone}`} className="btn-sec btn-sm rounded-full">
                    Позвонить
                  </a>
                </div>
              ))
            )}
          </div>
        )}

        {/* Вкладка: Принять оплату */}
        {tab === "payment" && (
          <div className="card space-y-4">
            <h2 className="text-base font-bold text-[#0f241b] dark:text-white">Принять оплату (офлайн-очередь)</h2>
            {!snapshot ? (
              <div className="text-sm text-[#567164]">
                Сначала загрузите локальную базу, когда появится интернет.
              </div>
            ) : !snapshot.canTakePayments ? (
              <div className="text-sm text-[#567164]">У вашей роли нет прав на приём оплат.</div>
            ) : (
              <form onSubmit={handleQueuePayment} className="space-y-3.5">
                <div>
                  <label className="label">Договор</label>
                  <select
                    value={payContractId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setPayContractId(id);
                      const found = activeContracts.find((x) => x.id === id);
                      if (found) {
                        const suggested = found.overdueAmount > 0 ? found.overdueAmount : found.nextDueAmount || found.monthlyPayment;
                        if (suggested > 0) setPayAmountRub((suggested / 100).toFixed(suggested % 100 === 0 ? 0 : 2));
                      }
                    }}
                    className="input"
                    required
                  >
                    <option value="">Выберите договор…</option>
                    {filteredActiveForPay.map((c) => (
                      <option key={c.id} value={c.id}>
                        №{c.number} · {c.clientName} ({c.productName}) — остаток {formatRub(c.remainingAmount)}
                      </option>
                    ))}
                  </select>
                </div>

                {selectedContract && (
                  <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-950 dark:bg-emerald-950/35 dark:text-emerald-100">
                    <span>Остаток: <strong>{formatRub(selectedContract.remainingAmount)}</strong></span>
                    {selectedContract.monthlyPayment > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmountRub((selectedContract.monthlyPayment / 100).toFixed(0))}
                        className="rounded-full bg-white px-2.5 py-0.5 font-semibold text-emerald-800 shadow-sm dark:bg-[#10231b] dark:text-emerald-200"
                      >
                        Платёж: {formatRub(selectedContract.monthlyPayment)}
                      </button>
                    )}
                    {selectedContract.overdueAmount > 0 && (
                      <button
                        type="button"
                        onClick={() => setPayAmountRub((selectedContract.overdueAmount / 100).toFixed(0))}
                        className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800 dark:bg-rose-900/50 dark:text-rose-200"
                      >
                        Просрочка: {formatRub(selectedContract.overdueAmount)}
                      </button>
                    )}
                  </div>
                )}

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Сумма (₽)</label>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={payAmountRub}
                      onChange={(e) => setPayAmountRub(e.target.value)}
                      placeholder="Например, 5000"
                      className="input"
                      required
                    />
                  </div>
                  <div>
                    <label className="label">Касса</label>
                    <select
                      value={payCashboxId}
                      onChange={(e) => setPayCashboxId(e.target.value)}
                      className="input"
                      required
                    >
                      {cashboxesWithPending.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.name} ({formatRub(b.balance)})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="label">Дата оплаты</label>
                    <input
                      type="date"
                      value={payDate}
                      onChange={(e) => setPayDate(e.target.value)}
                      className="input"
                      required
                    />
                  </div>
                  <div>
                    <label className="label">Комментарий (необязательно)</label>
                    <input
                      type="text"
                      value={payComment}
                      onChange={(e) => setPayComment(e.target.value)}
                      placeholder="Наличные / перевод"
                      className="input"
                      maxLength={500}
                    />
                  </div>
                </div>

                <button type="submit" className="btn w-full justify-center">
                  Сохранить оплату в очередь
                </button>
              </form>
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
                <input
                  type="text"
                  inputMode="decimal"
                  value={calcPrice}
                  onChange={(e) => setCalcPrice(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label className="label">Первый взнос (₽)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={calcDown}
                  onChange={(e) => setCalcDown(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label className="label">Наценка (%)</label>
                <input
                  type="text"
                  inputMode="decimal"
                  value={calcMarkupPct}
                  onChange={(e) => setCalcMarkupPct(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label className="label">Срок (месяцев)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={calcMonths}
                  onChange={(e) => setCalcMonths(e.target.value)}
                  className="input"
                />
              </div>
            </div>

            {"error" in calcResult ? (
              <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">
                {calcResult.error}
              </div>
            ) : (
              <div className="grid gap-3 rounded-2xl bg-emerald-50/70 p-4 sm:grid-cols-3 dark:bg-emerald-950/35">
                <div>
                  <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Итоговая сумма</div>
                  <div className="mt-1 text-lg font-bold text-[#0f241b] dark:text-white">
                    {formatRub(calcResult.res.total)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Наценка</div>
                  <div className="mt-1 text-lg font-bold text-emerald-700 dark:text-emerald-300">
                    {formatRub(calcResult.res.markup)}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#4a6659] dark:text-emerald-200/70">Ежемесячный платёж</div>
                  <div className="mt-1 text-lg font-bold text-[#0f241b] dark:text-white">
                    {formatRub(calcResult.res.monthly)}
                  </div>
                  {calcResult.res.lastPayment !== calcResult.res.monthly && (
                    <div className="mt-0.5 text-[11px] text-[#567164] dark:text-emerald-200/65">
                      Последний: {formatRub(calcResult.res.lastPayment)}
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </main>
    </div>
    </>
  );
}
