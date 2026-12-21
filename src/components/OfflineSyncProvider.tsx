"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { PwaLockGate } from "@/components/pwa/PwaLockGate";
import { PWA_REFRESH_SNAPSHOT_EVENT } from "@/lib/pwaFeedback";
import {
  listOfflineQueue,
  loadOfflineSnapshot,
  markOfflineOpError,
  OFFLINE_LAST_ORG_STORAGE_KEY,
  OFFLINE_LAST_SYNC_STORAGE_KEY,
  OFFLINE_QUEUE_EVENT,
  OFFLINE_SNAPSHOT_ETAG_KEY,
  registerBackgroundSync,
  removeOfflineOps,
  saveOfflineSnapshot,
  withCrossTabSyncLock,
} from "@/lib/offlineDb";
import {
  computeRetryBackoffMs,
  extractNextStaticAssets,
  isInstalledPwa,
  reconcileSyncResults,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";

const SNAPSHOT_TTL_MS = 2 * 60 * 1000;
const PWA_CACHE_NAME = "goraschet-pwa-v4";

async function warmOfflineShellCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(PWA_CACHE_NAME);
    const res = await fetch("/offline", { credentials: "same-origin", cache: "reload" });
    if (!res.ok) return;
    await cache.put("/offline", res.clone());
    const html = await res.text();
    const assets = extractNextStaticAssets(html);
    await Promise.allSettled(
      assets.map(async (assetUrl) => {
        const hit = await cache.match(assetUrl);
        if (!hit) await cache.add(assetUrl);
      }),
    );
  } catch {
    // ignore warmup failure on flaky network
  }
}

export function OfflineSyncProvider({ orgId }: { orgId: string }) {
  const [isPwa, setIsPwa] = useState(false);
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [warmupState, setWarmupState] = useState<"idle" | "warming" | "ready">("idle");
  const retryAttemptRef = useRef(0);
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warmupTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearRetryTimer = useCallback(() => {
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const refreshQueueCounts = useCallback(async () => {
    try {
      const q = await listOfflineQueue();
      setPendingCount(q.filter((i) => i.status === "pending").length);
      setErrorCount(q.filter((i) => i.status === "error").length);
    } catch {
      // ignore IndexedDB errors
    }
  }, []);

  const refreshSnapshot = useCallback(
    async (force = false): Promise<boolean> => {
      if (!isInstalledPwa()) return false;
      if (typeof navigator !== "undefined" && !navigator.onLine) return false;
      let savedEtag: string | null = null;
      try {
        const lastTs = Number(localStorage.getItem(OFFLINE_LAST_SYNC_STORAGE_KEY) || "0");
        const lastOrg = localStorage.getItem(OFFLINE_LAST_ORG_STORAGE_KEY);
        if (!force && lastOrg === orgId && Date.now() - lastTs < SNAPSHOT_TTL_MS) return true;
        if (lastOrg === orgId) {
          savedEtag = localStorage.getItem(OFFLINE_SNAPSHOT_ETAG_KEY);
        }
      } catch {
        // ignore
      }
      try {
        const headers: HeadersInit = {};
        if (savedEtag) headers["If-None-Match"] = savedEtag;
        const res = await fetch("/api/offline/snapshot", {
          credentials: "same-origin",
          cache: "no-store",
          headers,
        });
        if (res.status === 304) {
          try {
            localStorage.setItem(OFFLINE_LAST_SYNC_STORAGE_KEY, String(Date.now()));
          } catch {
            // ignore
          }
          return true;
        }
        if (!res.ok) return false;
        const etag = res.headers.get("ETag");
        const data = (await res.json()) as OfflineSnapshot;
        if (data && data.orgId) {
          await saveOfflineSnapshot(data);
          if (etag) {
            try {
              localStorage.setItem(OFFLINE_SNAPSHOT_ETAG_KEY, etag);
            } catch {
              // ignore
            }
          }
          return true;
        }
        return false;
      } catch {
        return false;
      }
    },
    [orgId],
  );

  const flushQueue = useCallback(async () => {
    if (!isInstalledPwa()) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) {
      void registerBackgroundSync();
      return;
    }

    const queue = await listOfflineQueue().catch(() => []);
    const pending = queue.filter((i) => i.status === "pending");
    if (pending.length === 0) return;

    const lockedResult = await withCrossTabSyncLock(async () => {
      setSyncing(true);
      try {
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
          if (res.status >= 500 || res.status === 429) {
            throw new Error("TRANSIENT_HTTP_" + res.status);
          }
          return { transient: false };
        }
        const data = (await res.json()) as { ok?: boolean; results?: OfflineSyncResultItem[] };
        if (!Array.isArray(data.results)) return { transient: false };

        const summary = reconcileSyncResults(pending, data.results);
        if (summary.removedOpIds.length > 0) {
          await removeOfflineOps(summary.removedOpIds);
        }
        for (const item of summary.remainingQueue) {
          if (item.status === "error") {
            await markOfflineOpError(item.opId, item.error || "Ошибка синхронизации");
          }
        }
        retryAttemptRef.current = 0;
        clearRetryTimer();
        await refreshQueueCounts();
        if (summary.appliedCount > 0 || summary.duplicateCount > 0) {
          await refreshSnapshot(true);
        }
        return { transient: false };
      } catch {
        return { transient: true };
      } finally {
        setSyncing(false);
      }
    });

    if (lockedResult?.transient) {
      void registerBackgroundSync();
      const delay = computeRetryBackoffMs(retryAttemptRef.current++);
      clearRetryTimer();
      retryTimerRef.current = setTimeout(() => {
        void flushQueue();
      }, delay);
    }
  }, [clearRetryTimer, refreshQueueCounts, refreshSnapshot]);

  useEffect(() => {
    if (!isInstalledPwa()) {
      setIsPwa(false);
      return;
    }
    setIsPwa(true);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    if (navigator.storage && typeof navigator.storage.persist === "function") {
      navigator.storage.persist().catch(() => {});
    }

    const isOnlineNow = typeof navigator === "undefined" ? true : navigator.onLine;
    setOnline(isOnlineNow);
    void refreshQueueCounts();

    // Первый запуск установленного PWA (кэш IndexedDB ещё пуст):
    // прогреваем /offline + статику + snapshot с коротким Сбер-тостом.
    // Все последующие запуски — полностью невидимы в фоне через ETag/304.
    void (async () => {
      const existing = await loadOfflineSnapshot().catch(() => null);
      if (!existing && isOnlineNow) {
        setWarmupState("warming");
        const [, snapOk] = await Promise.all([warmOfflineShellCache(), refreshSnapshot(true)]);
        if (snapOk) {
          setWarmupState("ready");
          warmupTimerRef.current = setTimeout(() => setWarmupState("idle"), 2500);
        } else {
          setWarmupState("idle");
        }
      } else {
        await refreshSnapshot(false);
      }
      await flushQueue();
    })();

    const onOnline = () => {
      setOnline(true);
      retryAttemptRef.current = 0;
      clearRetryTimer();
      void flushQueue().then(() => refreshSnapshot(false));
    };
    const onOffline = () => {
      setOnline(false);
      clearRetryTimer();
    };
    const onQueueChanged = () => {
      void refreshQueueCounts();
      if (typeof navigator === "undefined" || navigator.onLine) {
        void flushQueue();
      } else {
        void registerBackgroundSync();
      }
    };
    const onSwMessage = (event: MessageEvent) => {
      if (event.data && event.data.type === "GORASCHET_SYNC_NOW") {
        void flushQueue();
      }
    };

    const onPullRefresh = () => {
      void refreshSnapshot(true);
    };
    window.addEventListener(PWA_REFRESH_SNAPSHOT_EVENT, onPullRefresh);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", onSwMessage);
    }
    return () => {
      clearRetryTimer();
      if (warmupTimerRef.current) clearTimeout(warmupTimerRef.current);
      window.removeEventListener(PWA_REFRESH_SNAPSHOT_EVENT, onPullRefresh);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [clearRetryTimer, flushQueue, refreshQueueCounts, refreshSnapshot]);

  if (!isPwa) return null;

  // Краткий тост первичной подготовки при первом запуске PWA
  if (online && pendingCount === 0 && errorCount === 0 && warmupState !== "idle") {
    return (
      <>
      <PwaLockGate />
      <div className="no-print fixed bottom-20 left-1/2 z-40 -translate-x-1/2 md:bottom-5">
        <div className="inline-flex items-center gap-2 whitespace-nowrap rounded-full border border-emerald-300/80 bg-emerald-50/95 px-4 py-2 text-xs font-semibold text-emerald-900 shadow-lg backdrop-blur-xl dark:border-emerald-400/30 dark:bg-emerald-950/90 dark:text-emerald-200">
          <span
            className={
              "h-2 w-2 rounded-full bg-emerald-500 " + (warmupState === "warming" ? "animate-pulse" : "")
            }
          />
          <span>
            {warmupState === "warming" ? "Подготовка офлайн-режима…" : "Готово к работе без интернета ✓"}
          </span>
        </div>
      </div>
      </>
    );
  }

  // В обычном режиме онлайн с пустой очередью — ничего не рендерим, кроме PwaLockGate (шаблон 100% без изменений).
  if (online && pendingCount === 0 && errorCount === 0) {
    return <PwaLockGate />;
  }

  const isAmber = !online || errorCount > 0;
  let label = "";
  if (!online) {
    label = pendingCount > 0 ? `Нет интернета · в очереди: ${pendingCount} — офлайн-режим` : "Нет интернета — открыть офлайн-режим";
  } else if (syncing) {
    label = `Синхронизация операций (${pendingCount})…`;
  } else if (pendingCount > 0) {
    label = `Ожидают синхронизации: ${pendingCount}`;
  } else if (errorCount > 0) {
    label = `Ошибки синхронизации (${errorCount}) — проверить`;
  }

  return (
    <>
    <PwaLockGate />
    <div className="no-print fixed bottom-20 left-1/2 z-40 -translate-x-1/2 md:bottom-5">
      <Link
        href="/offline"
        className={
          "inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-4 py-2 text-xs font-semibold shadow-lg backdrop-blur-xl transition active:scale-95 " +
          (isAmber
            ? "border-amber-300/80 bg-amber-50/95 text-amber-900 hover:bg-amber-100 dark:border-amber-400/30 dark:bg-amber-950/90 dark:text-amber-200"
            : "border-emerald-300/80 bg-emerald-50/95 text-emerald-900 hover:bg-emerald-100 dark:border-emerald-400/30 dark:bg-emerald-950/90 dark:text-emerald-200")
        }
      >
        <span className={"h-2 w-2 rounded-full " + (isAmber ? "bg-amber-500" : "animate-pulse bg-emerald-500")} />
        <span>{label}</span>
      </Link>
    </div>
    </>
  );
}
