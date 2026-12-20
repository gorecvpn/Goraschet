"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isInstalledPwa } from "@/lib/offlineSyncPure";

const UPDATE_POLL_INTERVAL_MS = 30 * 60 * 1000;

export function SwRegister() {
  const [waitingWorker, setWaitingWorker] = useState<ServiceWorker | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const reloadingRef = useRef(false);

  const attachUpdateListeners = useCallback((reg: ServiceWorkerRegistration) => {
    if (reg.waiting && navigator.serviceWorker.controller) {
      setWaitingWorker(reg.waiting);
      setDismissed(false);
    }

    const onUpdateFound = () => {
      const installing = reg.installing;
      if (!installing) return;
      installing.addEventListener("statechange", () => {
        if (installing.state === "installed" && navigator.serviceWorker.controller) {
          setWaitingWorker(reg.waiting ?? installing);
          setDismissed(false);
        }
      });
    };

    reg.addEventListener("updatefound", onUpdateFound);
    return () => reg.removeEventListener("updatefound", onUpdateFound);
  }, []);

  useEffect(() => {
    if (!isInstalledPwa()) return;
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;

    let activeReg: ServiceWorkerRegistration | null = null;
    let detach: (() => void) | undefined;

    const triggerCheck = () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      activeReg?.update().catch(() => {});
    };

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((reg) => {
        activeReg = reg;
        detach = attachUpdateListeners(reg);
        triggerCheck();
      })
      .catch(() => {});

    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        triggerCheck();
      }
    };

    const interval = setInterval(triggerCheck, UPDATE_POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      detach?.();
    };
  }, [attachUpdateListeners]);

  const handleApplyUpdate = () => {
    if (!waitingWorker || updating) return;
    setUpdating(true);

    const doReload = () => {
      if (reloadingRef.current) return;
      reloadingRef.current = true;
      window.location.reload();
    };

    navigator.serviceWorker.addEventListener("controllerchange", doReload, { once: true });
    waitingWorker.postMessage({ type: "SKIP_WAITING" });
    // Запасной перезапуск, если controllerchange уже сработал
    setTimeout(doReload, 3000);
  };

  if (!waitingWorker || dismissed) return null;

  return (
    <div className="no-print fixed inset-x-3 bottom-24 z-50 mx-auto max-w-md md:bottom-6">
      <div className="flex items-center justify-between gap-3 rounded-2xl border border-emerald-300/70 bg-white/95 px-4 py-3 shadow-[0_12px_32px_rgba(15,45,30,0.18)] backdrop-blur-xl dark:border-emerald-400/25 dark:bg-[#10221a]/95">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-[#0d2118] dark:text-white">
            Доступно обновление ГораСчёта
          </div>
          <div className="text-[11px] text-[#567164] dark:text-emerald-200/70">
            Нажмите, чтобы обновить без переустановки
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            disabled={updating}
            onClick={handleApplyUpdate}
            className="rounded-xl px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition active:scale-95 disabled:opacity-60"
            style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
          >
            {updating ? "Обновление…" : "Обновить"}
          </button>
          <button
            type="button"
            aria-label="Скрыть уведомление об обновлении"
            onClick={() => setDismissed(true)}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-sm text-[#567164] hover:bg-emerald-50 dark:text-emerald-200/70 dark:hover:bg-emerald-950/60"
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
