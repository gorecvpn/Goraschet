"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  fetchWithTimeout,
  isInstalledPwa,
  mapRouteToOfflineUrl,
  reconcileSyncResults,
  type OfflineSnapshot,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";

const SNAPSHOT_TTL_MS = 2 * 60 * 1000;
const PWA_CACHE_NAME = "goraschet-pwa-v11";
const PAGES_CACHE_NAME = "goraschet-pages-v11";
const WARMUP_PAGE_ROUTES = ["/dashboard", "/clients", "/clients/new", "/payments", "/contracts", "/debtors"];
const PAGES_WARMUP_TTL_MS = 5 * 60 * 1000;
const PAGES_WARMUP_KEY = "goraschet_pages_warmed_at_v8";
const OFFLINE_FETCH_TIMEOUT_MS = 9000;

/** Мягко прогревает полные HTML-страницы кабинета, чтобы SW отдал их без интернета. */
async function warmCabinetPagesCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const last = Number(localStorage.getItem(PAGES_WARMUP_KEY) || "0");
    if (Date.now() - last < PAGES_WARMUP_TTL_MS) return;
    localStorage.setItem(PAGES_WARMUP_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  for (const route of WARMUP_PAGE_ROUTES) {
    if (typeof navigator !== "undefined" && !navigator.onLine) return;
    try {
      const cache = await caches.open(PAGES_CACHE_NAME);
      const res = await fetchWithTimeout(
        route,
        { credentials: "same-origin", cache: "default", headers: { Accept: "text/html" } },
        OFFLINE_FETCH_TIMEOUT_MS,
      );
      const ct = res.headers.get("content-type") || "";
      if (!res.ok || res.redirected || !ct.includes("text/html")) continue;
      const finalPath = new URL(res.url || route, window.location.origin).pathname;
      if (finalPath !== route) continue;
      await cache.put(route, res.clone());
    } catch {
      // ignore warmup failure on flaky network
    }
  }
}

async function warmOfflineShellCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  try {
    const cache = await caches.open(PWA_CACHE_NAME);
    const res = await fetchWithTimeout("/offline", { credentials: "same-origin", cache: "reload" }, OFFLINE_FETCH_TIMEOUT_MS);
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
        const res = await fetchWithTimeout("/api/offline/snapshot", {
          credentials: "same-origin",
          cache: "no-store",
          headers,
        }, OFFLINE_FETCH_TIMEOUT_MS);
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

    const queue = await listOfflineQueue().catch(() => []);
    const pending = queue.filter((i) => i.status === "pending");
    if (pending.length === 0) return;

    const lockedResult = await withCrossTabSyncLock(async () => {
      setSyncing(true);
      try {
        const res = await fetchWithTimeout("/api/offline/sync", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ops: pending.map((op) => ({
              opId: op.opId,
              type: op.type,
              createdAt: op.createdAt,
              payload: op.payload,
            })),
          }),
        }, 8000);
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
      try {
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
      } finally {
        // Не оставляем тост подготовки висеть, если сеть оборвалась/запрос прерван по таймауту.
        warmupTimerRef.current ??= setTimeout(() => setWarmupState("idle"), 2500);
      }
      // Отложенно (через 4 с, не мешая переключению вкладок) сохраняем страницы кабинета для офлайна.
      setTimeout(() => {
        void warmCabinetPagesCache();
      }, 4000);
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
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        void flushQueue();
      }
    };
    const onFocusOrPageShow = () => {
      void flushQueue();
    };
    window.addEventListener(PWA_REFRESH_SNAPSHOT_EVENT, onPullRefresh);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    window.addEventListener(OFFLINE_QUEUE_EVENT, onQueueChanged);
    window.addEventListener("focus", onFocusOrPageShow);
    window.addEventListener("pageshow", onFocusOrPageShow);
    document.addEventListener("visibilitychange", onVisibilityChange);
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
      window.removeEventListener("focus", onFocusOrPageShow);
      window.removeEventListener("pageshow", onFocusOrPageShow);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      if ("serviceWorker" in navigator) {
        navigator.serviceWorker.removeEventListener("message", onSwMessage);
      }
    };
  }, [clearRetryTimer, flushQueue, refreshQueueCounts, refreshSnapshot]);

  // Авто-синхронизация каждые 5 секунд, пока есть неотправленные операции и вкладка видима.
  useEffect(() => {
    if (!isPwa || pendingCount === 0) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void flushQueue();
      }
    }, 5000);
    return () => window.clearInterval(id);
  }, [isPwa, pendingCount, flushQueue]);

  // Офлайн-навигация в установленном PWA: клиентский переход Next.js (<Link>) делает RSC-запрос,
  // который без сети зависает/падает. Перехватываем клики по внутренним ссылкам и делаем обычную
  // навигацию браузера — SW отдаёт сохранённую полную страницу кабинета или /offline?tab=…
  useEffect(() => {
    if (!isInstalledPwa()) return;

    const resolveOfflineTarget = async (href: string): Promise<string> => {
      try {
        if (typeof caches !== "undefined") {
          const url = new URL(href, window.location.origin);
          const cache = await caches.open(PAGES_CACHE_NAME);
          const hit = await cache.match(url.pathname);
          if (hit) return url.pathname + url.search;
        }
      } catch {
        // ignore cache lookup errors
      }
      return mapRouteToOfflineUrl(href);
    };

    const onClickCapture = (e: MouseEvent) => {
      if (typeof navigator !== "undefined" && navigator.onLine) return;
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const a = el?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      if (a.target && a.target !== "_self") return;
      if (a.hasAttribute("download")) return;
      const raw = a.getAttribute("href") || "";
      if (!raw || raw.startsWith("#")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === "/offline" || url.pathname.startsWith("/api/")) return;
      e.preventDefault();
      e.stopPropagation();
      void resolveOfflineTarget(url.pathname + url.search).then((target) => {
        window.location.assign(target);
      });
    };

    document.addEventListener("click", onClickCapture, true);
    return () => {
      document.removeEventListener("click", onClickCapture, true);
    };
  }, []);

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
      <a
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
      </a>
    </div>
    </>
  );
}
