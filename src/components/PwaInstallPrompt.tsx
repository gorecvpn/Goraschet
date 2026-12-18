"use client";
import { useEffect, useState } from "react";

// Событие установки PWA (Chromium: Android, ПК, Яндекс, Edge).
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
};

const DISMISS_KEY = "goraschet-install-dismissed";

type Mode = "native" | "ios" | "fallback";

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const mm = window.matchMedia?.("(display-mode: standalone)").matches;
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return Boolean(mm || iosStandalone);
}

function isIos(): boolean {
  const ua = navigator.userAgent || "";
  // iPadOS 13+ представляется как Mac, но с сенсорным экраном.
  const iPadOs = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return /iPad|iPhone|iPod/.test(ua) || iPadOs;
}

/** Предложение установить приложение ГораСчёт (показывается на главной странице). */
export function PwaInstallPrompt() {
  const [visible, setVisible] = useState(false);
  const [deferred, setDeferred] = useState<BeforeInstallPromptEvent | null>(null);
  const [ios, setIos] = useState(false);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    if (isStandalone()) return;
    try {
      if (sessionStorage.getItem(DISMISS_KEY) === "1") return;
    } catch {
      /* sessionStorage может быть недоступен */
    }
    setIos(isIos());
    setVisible(true);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferred(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferred(null);
      setVisible(false);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const onModeChange = () => {
      if (isStandalone()) setVisible(false);
    };
    mq?.addEventListener?.("change", onModeChange);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
      mq?.removeEventListener?.("change", onModeChange);
    };
  }, []);

  if (!visible) return null;

  const mode: Mode = deferred ? "native" : ios ? "ios" : "fallback";

  const dismiss = () => {
    try {
      sessionStorage.setItem(DISMISS_KEY, "1");
    } catch {
      /* ignore */
    }
    setVisible(false);
  };

  const install = async () => {
    if (deferred) {
      try {
        await deferred.prompt();
        const choice = await deferred.userChoice;
        setDeferred(null);
        if (choice.outcome === "accepted") setVisible(false);
      } catch {
        setDeferred(null);
        setShowHelp(true);
      }
      return;
    }
    setShowHelp((v) => !v);
  };

  return (
    <div
      role="dialog"
      aria-label="Установить приложение ГораСчёт"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-40 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-4 sm:pb-5"
    >
      <div className="pointer-events-auto page-enter relative mx-auto w-full max-w-2xl overflow-hidden rounded-[24px] border border-emerald-400/25 bg-white/95 p-3.5 shadow-[0_18px_48px_rgba(9,36,27,0.22)] backdrop-blur-xl dark:border-emerald-400/20 dark:bg-[#0f1d18]/95 sm:p-4">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-10 -top-12 h-36 w-36 rounded-full opacity-70 blur-2xl"
          style={{ background: "radial-gradient(circle, rgba(25,185,101,0.35) 0%, transparent 70%)" }}
        />
        <div className="relative flex items-start gap-3">
          <img
            src="/icons/icon-192.png"
            alt=""
            width={48}
            height={48}
            className="h-11 w-11 shrink-0 rounded-2xl shadow-sm sm:h-12 sm:w-12"
          />
          <div className="min-w-0 flex-1 pr-7">
            <div className="text-[15px] font-bold leading-snug text-[#0d2118] dark:text-white sm:text-base">
              Установить приложение ГораСчёт
            </div>
            <p className="mt-0.5 text-xs leading-snug text-[#567164] dark:text-emerald-100/65 sm:text-sm">
              Быстрый доступ с экрана «Домой», работает как обычное приложение.
            </p>
          </div>
          <button
            type="button"
            onClick={dismiss}
            aria-label="Закрыть"
            className="absolute -right-1 -top-1 flex h-8 w-8 items-center justify-center rounded-full text-lg leading-none text-[#567164] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/70 dark:hover:bg-emerald-900/40 dark:hover:text-white"
          >
            ×
          </button>
        </div>

        {showHelp && mode === "ios" && (
          <ol className="relative mt-3 space-y-1.5 rounded-2xl bg-emerald-50/80 p-3 text-xs leading-snug text-[#0d2118] dark:bg-emerald-950/40 dark:text-emerald-50 sm:text-sm">
            <li className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#19b965] text-[11px] font-bold text-white">1</span>
              <span className="min-w-0">
                Нажмите «Поделиться»{" "}
                <svg aria-hidden viewBox="0 0 24 24" className="inline-block h-4 w-4 -translate-y-px align-middle text-[#158f48] dark:text-emerald-300" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 3v12" />
                  <path d="m8 7 4-4 4 4" />
                  <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
                </svg>{" "}
                (значок со стрелкой вверх) внизу экрана
              </span>
            </li>
            <li className="flex gap-2">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#19b965] text-[11px] font-bold text-white">2</span>
              <span className="min-w-0">Выберите «На экран „Домой“» → «Добавить»</span>
            </li>
          </ol>
        )}

        {showHelp && mode === "fallback" && (
          <p className="relative mt-3 rounded-2xl bg-emerald-50/80 p-3 text-xs leading-snug text-[#0d2118] dark:bg-emerald-950/40 dark:text-emerald-50 sm:text-sm">
            Откройте меню браузера (⋮) и нажмите «Установить приложение» или «Добавить на главный экран».
          </p>
        )}

        <div className="relative mt-3 flex items-center gap-2">
          <button type="button" onClick={install} className="btn min-w-0 flex-1 rounded-2xl px-4 py-2.5 text-sm sm:flex-none sm:px-6">
            <svg aria-hidden viewBox="0 0 24 24" className="h-4 w-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 4v11" />
              <path d="m7 10 5 5 5-5" />
              <path d="M5 20h14" />
            </svg>
            Установить
          </button>
          <button type="button" onClick={dismiss} className="btn-sec shrink-0 rounded-2xl px-4 py-2.5 text-sm">
            Позже
          </button>
        </div>
      </div>
    </div>
  );
}
