"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isInstalledPwa } from "@/lib/offlineSyncPure";
import { clearOfflineData } from "@/lib/offlineDb";
import { logoutAction } from "@/app/(auth)/actions";
import {
  clearPwaLockConfig,
  isSessionUnlocked,
  loadPwaLockConfig,
  markSessionLocked,
  markSessionUnlocked,
  PWA_LOCK_CHANGED_EVENT,
  PWA_LOCK_HIDDEN_AT_KEY,
  PWA_LOCK_MAX_ATTEMPTS,
  PWA_LOCK_NOW_EVENT,
  savePwaLockConfig,
  shouldAutoLockAfterBackground,
  shouldLockoutOnFailedAttempt,
  verifyBiometric,
  verifyPinAgainstConfig,
  type PwaLockConfig,
} from "@/lib/pwaLock";

async function cleanupAndSignOut() {
  await clearOfflineData().catch(() => {});
  clearPwaLockConfig();
  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
    }
  } catch {
    // ignore push cleanup errors when offline
  }
  try {
    await logoutAction();
  } catch {
    if (typeof window !== "undefined") {
      window.location.href = "/login";
    }
  }
}

export function PwaLockGate() {
  const [locked, setLocked] = useState(false);
  const [config, setConfig] = useState<PwaLockConfig | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const autoBioTriedRef = useRef(false);

  const syncLockState = useCallback(() => {
    if (!isInstalledPwa()) {
      setLocked(false);
      setConfig(null);
      return;
    }
    const cfg = loadPwaLockConfig();
    setConfig(cfg);
    if (!cfg || !cfg.enabled) {
      setLocked(false);
      return;
    }
    if (!isSessionUnlocked()) {
      setLocked(true);
    }
  }, []);

  useEffect(() => {
    syncLockState();

    const onLockNow = () => {
      const cfg = loadPwaLockConfig();
      if (!isInstalledPwa() || !cfg?.enabled) return;
      autoBioTriedRef.current = false;
      setConfig(cfg);
      setPin("");
      setError(null);
      setLocked(true);
    };

    const onConfigChanged = () => {
      syncLockState();
    };

    const onVisibility = () => {
      if (!isInstalledPwa()) return;
      const cfg = loadPwaLockConfig();
      if (!cfg?.enabled) return;
      if (document.visibilityState === "hidden") {
        try {
          localStorage.setItem(PWA_LOCK_HIDDEN_AT_KEY, String(Date.now()));
        } catch {
          // ignore
        }
      } else if (document.visibilityState === "visible") {
        let hiddenAt: number | null = null;
        try {
          const raw = localStorage.getItem(PWA_LOCK_HIDDEN_AT_KEY);
          hiddenAt = raw ? Number(raw) : null;
        } catch {
          hiddenAt = null;
        }
        if (shouldAutoLockAfterBackground(hiddenAt, Date.now(), cfg.timeoutMs)) {
          markSessionLocked();
          autoBioTriedRef.current = false;
          setConfig(cfg);
          setPin("");
          setError(null);
          setLocked(true);
        }
      }
    };

    window.addEventListener(PWA_LOCK_NOW_EVENT, onLockNow);
    window.addEventListener(PWA_LOCK_CHANGED_EVENT, onConfigChanged);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener(PWA_LOCK_NOW_EVENT, onLockNow);
      window.removeEventListener(PWA_LOCK_CHANGED_EVENT, onConfigChanged);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [syncLockState]);

  const handleBiometricUnlock = useCallback(async () => {
    if (!config?.biometricEnabled || !config.credentialId || busy) return;
    setBusy(true);
    setError(null);
    const ok = await verifyBiometric(config.credentialId);
    setBusy(false);
    if (ok) {
      const updated = { ...config, failedAttempts: 0 };
      savePwaLockConfig(updated);
      setConfig(updated);
      markSessionUnlocked();
      setPin("");
      setLocked(false);
    } else {
      setError("Не удалось подтвердить биометрию. Введите ПИН-код.");
    }
  }, [busy, config]);

  useEffect(() => {
    if (locked && config?.biometricEnabled && config.credentialId && !autoBioTriedRef.current) {
      autoBioTriedRef.current = true;
      void handleBiometricUnlock();
    }
  }, [locked, config, handleBiometricUnlock]);

  const submitPin = useCallback(
    async (candidate: string) => {
      if (!config || busy) return;
      setBusy(true);
      setError(null);
      const valid = await verifyPinAgainstConfig(candidate, config);
      if (valid) {
        const updated = { ...config, failedAttempts: 0 };
        savePwaLockConfig(updated);
        setConfig(updated);
        markSessionUnlocked();
        setPin("");
        setBusy(false);
        setLocked(false);
        return;
      }
      const nextAttempts = (config.failedAttempts || 0) + 1;
      if (shouldLockoutOnFailedAttempt(nextAttempts)) {
        setError("Превышено число попыток. Кэш очищен, выполняется выход…");
        await cleanupAndSignOut();
        return;
      }
      const updated = { ...config, failedAttempts: nextAttempts };
      savePwaLockConfig(updated);
      setConfig(updated);
      setPin("");
      setBusy(false);
      const remaining = PWA_LOCK_MAX_ATTEMPTS - nextAttempts;
      setError(`Неверный ПИН-код. Осталось попыток: ${remaining}`);
    },
    [busy, config],
  );

  const pushDigit = useCallback(
    (digit: string) => {
      if (busy) return;
      setError(null);
      setPin((prev) => {
        if (prev.length >= 4) return prev;
        const next = prev + digit;
        if (next.length === 4) {
          void submitPin(next);
        }
        return next;
      });
    },
    [busy, submitPin],
  );

  const popDigit = useCallback(() => {
    if (busy) return;
    setPin((prev) => prev.slice(0, -1));
  }, [busy]);

  if (!locked || !config?.enabled) return null;

  return (
    <div
      className="no-print fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#f3f7f4]/98 px-6 backdrop-blur-2xl dark:bg-[#08150f]/98"
      style={{
        paddingTop: "max(1.5rem, env(safe-area-inset-top))",
        paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
      }}
    >
      <div className="flex w-full max-w-xs flex-col items-center">
        <div
          className="mb-4 flex h-16 w-16 items-center justify-center rounded-[22px] shadow-lg"
          style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
        >
          <img src="/icon.svg" alt="ГораСчёт" className="h-11 w-11 rounded-xl" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-[#0d2118] dark:text-white">
          Вход в ГораСчёт
        </h1>
        <p className="mt-1 text-center text-xs text-[#567164] dark:text-emerald-100/65">
          Введите 4-значный ПИН-код{config.biometricEnabled ? " или используйте биометрию" : ""}
        </p>

        {/* PIN dots */}
        <div className="my-6 flex items-center gap-4" aria-label="Ввод ПИН-кода">
          {[0, 1, 2, 3].map((i) => {
            const filled = i < pin.length;
            return (
              <span
                key={i}
                className={
                  "h-3.5 w-3.5 rounded-full transition-all duration-150 " +
                  (filled
                    ? "scale-110 bg-[#19b965] shadow-[0_0_10px_rgba(25,185,101,0.5)]"
                    : "border-2 border-[#148f47]/35 bg-transparent dark:border-emerald-400/35")
                }
              />
            );
          })}
        </div>

        {error && (
          <p className="mb-4 text-center text-xs font-medium text-rose-600 dark:text-rose-400">
            {error}
          </p>
        )}

        {config.biometricEnabled && config.credentialId && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleBiometricUnlock()}
            className="mb-5 w-full rounded-2xl px-4 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(25,185,101,0.35)] transition active:scale-[0.98] disabled:opacity-60"
            style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
          >
            Войти по Face ID / отпечатку
          </button>
        )}

        {/* Numeric keypad */}
        <div className="grid w-full grid-cols-3 gap-3">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              disabled={busy}
              onClick={() => pushDigit(d)}
              className="flex h-14 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.08] bg-white/90 text-xl font-semibold text-[#0d2118] shadow-sm transition active:scale-95 hover:bg-emerald-50/70 dark:border-emerald-400/15 dark:bg-[#12241c] dark:text-white dark:hover:bg-[#173024]"
            >
              {d}
            </button>
          ))}
          <div className="flex h-14 items-center justify-center">
            {config.biometricEnabled && config.credentialId ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleBiometricUnlock()}
                aria-label="Face ID или отпечаток"
                className="flex h-14 w-full items-center justify-center rounded-2xl border border-emerald-500/20 bg-emerald-50/80 text-xs font-semibold text-emerald-700 transition active:scale-95 dark:border-emerald-400/20 dark:bg-emerald-950/60 dark:text-emerald-300"
              >
                Face ID
              </button>
            ) : null}
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={() => pushDigit("0")}
            className="flex h-14 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.08] bg-white/90 text-xl font-semibold text-[#0d2118] shadow-sm transition active:scale-95 hover:bg-emerald-50/70 dark:border-emerald-400/15 dark:bg-[#12241c] dark:text-white dark:hover:bg-[#173024]"
          >
            0
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={popDigit}
            aria-label="Стереть цифру"
            className="flex h-14 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.08] bg-white/75 text-lg font-semibold text-[#567164] transition active:scale-95 hover:bg-emerald-50/70 dark:border-emerald-400/15 dark:bg-[#12241c]/80 dark:text-emerald-200/80"
          >
            ⌫
          </button>
        </div>

        <button
          type="button"
          onClick={() => void cleanupAndSignOut()}
          className="mt-6 text-xs font-medium text-[#567164] underline-offset-4 hover:underline dark:text-emerald-200/65"
        >
          Выйти из аккаунта
        </button>
      </div>
    </div>
  );
}
