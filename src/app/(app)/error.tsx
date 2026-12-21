"use client";

import { useEffect, useState } from "react";
import { isStaleServerActionError, shouldAutoReload, STALE_RELOAD_KEY } from "@/lib/stale-action";
import { isInstalledPwa, isNetworkLikeError } from "@/lib/offlineSyncPure";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const stale = isStaleServerActionError(error);
  const [reloading, setReloading] = useState(stale);

  // Установленное PWA: переходим на /offline ТОЛЬКО если действительно нет сети (!navigator.onLine).
  // Если сеть есть, а упала загрузка чанка после свежего деплоя (ChunkLoadError) — один раз перезагружаем страницу.
  useEffect(() => {
    if (stale) return;
    const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
    if (isOffline) {
      if (isInstalledPwa()) {
        window.location.replace("/offline");
      }
      return;
    }
    if (isNetworkLikeError(error)) {
      let last: number | null = null;
      try {
        const v = sessionStorage.getItem(STALE_RELOAD_KEY);
        last = v ? Number(v) : null;
      } catch {}
      const now = Date.now();
      if (shouldAutoReload(last, now)) {
        try {
          sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
        } catch {}
        window.location.reload();
      }
    }
  }, [stale, error]);

  useEffect(() => {
    if (!stale) return;
    let last: number | null = null;
    try {
      const v = sessionStorage.getItem(STALE_RELOAD_KEY);
      last = v ? Number(v) : null;
    } catch {}
    const now = Date.now();
    if (shouldAutoReload(last, now)) {
      try {
        sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
      } catch {}
      window.location.reload();
    } else {
      setReloading(false);
    }
  }, [stale]);

  if (stale) {
    return (
      <div className="card mx-auto mt-10 max-w-md text-center">
        <h2 className="text-lg font-semibold">Приложение обновилось</h2>
        <p className="muted mt-1 text-sm">
          {reloading ? "Обновляем страницу…" : "Обновите страницу и повторите действие. Данные не были сохранены."}
        </p>
        <button className="btn mt-4" onClick={() => window.location.reload()}>Обновить</button>
      </div>
    );
  }

  return (
    <div className="card mx-auto mt-10 max-w-md text-center">
      <h2 className="text-lg font-semibold">Что-то пошло не так</h2>
      <p className="muted mt-1 text-sm">{error.digest ? "Код ошибки: " + error.digest : "Попробуйте ещё раз."}</p>
      <button className="btn mt-4" onClick={reset}>Повторить</button>
    </div>
  );
}
