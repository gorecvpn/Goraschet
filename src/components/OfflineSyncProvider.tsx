"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  listOfflineQueue,
  markOfflineOpError,
  OFFLINE_LAST_ORG_STORAGE_KEY,
  OFFLINE_LAST_SYNC_STORAGE_KEY,
  OFFLINE_QUEUE_EVENT,
  removeOfflineOps,
  saveOfflineSnapshot,
} from "@/lib/offlineDb";
import {
  isInstalledPwa,
  reconcileSyncResults,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";

const SNAPSHOT_TTL_MS = 2 * 60 * 1000;

export function OfflineSyncProvider({ orgId }: { orgId: string }) {
  const [isPwa, setIsPwa] = useState(false);
  const [online, setOnline] = useState(true);
  const [pendingCount, setPendingCount] = useState(0);
  const [errorCount, setErrorCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const syncingRef = useRef(false);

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
    async (force = false) => {
      if (!isInstalledPwa()) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (!force) {
        try {
          const lastTs = Number(localStorage.getItem(OFFLINE_LAST_SYNC_STORAGE_KEY) || "0");
          const lastOrg = localStorage.getItem(OFFLINE_LAST_ORG_STORAGE_KEY);
          if (lastOrg === orgId && Date.now() - lastTs < SNAPSHOT_TTL_MS) return;
        } catch {
          // ignore
        }
      }
      try {
        const res = await fetch("/api/offline/snapshot", { credentials: "same-origin", cache: "no-store" });
        if (!res.ok) return;
        const data = (await res.json()) as OfflineSnapshot;
        if (data && data.orgId) {
          await saveOfflineSnapshot(data);
        }
      } catch {
        // network error while refreshing snapshot — ignore silently
      }
    },
    [orgId],
  );

  const flushQueue = useCallback(async () => {
    if (!isInstalledPwa()) return;
    if (syncingRef.current) return;
    if (typeof navigator !== "undefined" && !navigator.onLine) return;

    const queue = await listOfflineQueue().catch(() => []);
    const pending = queue.filter((i) => i.status === "pending");
    if (pending.length === 0) return;

    syncingRef.current = true;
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
      if (!res.ok) return;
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
      await refreshQueueCounts();
      if (summary.appliedCount > 0 || summary.duplicateCount > 0) {
        await refreshSnapshot(true);
      }
    } catch {
      // network dropped mid-sync — keep queue intact
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [refreshQueueCounts, refreshSnapshot]);

  useEffect(() => {
    if (!isInstalledPwa()) {
      setIsPwa(false);
      return;
    }
    setIsPwa(true);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    setOnline(typeof navigator === "undefined" ? true : navigator.onLine);
    void refreshQueueCounts();
    void refreshSnapshot(false);
    void flushQueue();

    const onOnline = () => {
      setOnline(true);
      void flushQueue().then(() => refreshSnapshot(false));
    };
    const onOffline = () => {
      setOnline(false);
    };
    const onQueueChanged = () => {
      void refreshQueueCounts();
      if (typeof navigator === "undefined" || navigator.onLine) {
        void flushQueue();
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
    };
  }, [flushQueue, refreshQueueCounts, refreshSnapshot]);

  // В обычном браузере ИЛИ когда сеть есть и очередь пуста — ничего не рендерим (шаблон 100% без изменений).
  if (!isPwa || (online && pendingCount === 0 && errorCount === 0)) {
    return null;
  }

  const isAmber = !online || errorCount > 0;
  let label = "";
  if (!online) {
    label = pendingCount > 0 ? `Нет интернета · в очереди: ${pendingCount} — офлайн-режим` : "Нет интернета — открыть офлайн-режим";
  } else if (syncing) {
    label = `Синхронизация оплат (${pendingCount})…`;
  } else if (pendingCount > 0) {
    label = `Ожидают синхронизации: ${pendingCount}`;
  } else if (errorCount > 0) {
    label = `Ошибки синхронизации (${errorCount}) — проверить`;
  }

  return (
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
  );
}
