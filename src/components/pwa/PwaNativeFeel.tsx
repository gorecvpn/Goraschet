"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isInstalledPwa } from "@/lib/offlineSyncPure";
import {
  HAPTIC_PRIMARY,
  HAPTIC_TAP,
  PWA_REFRESH_SNAPSHOT_EVENT,
  PWA_SPLASH_SHOWN_KEY,
  syncAppBadge,
  triggerHaptic,
} from "@/lib/pwaFeedback";

const PULL_THRESHOLD_PX = 65;
const PULL_MAX_PX = 96;

export function PwaNativeFeel() {
  const pathname = usePathname();
  const router = useRouter();

  // 1) Instant cold-launch splash screen (installed PWA only, once per session)
  const [splashState, setSplashState] = useState<"hidden" | "visible" | "fading">("hidden");

  // 2) Thin top emerald loading bar on route transitions
  const [routeLoading, setRouteLoading] = useState(false);
  const prevPathRef = useRef<string | null>(null);

  // 3) Pull-to-refresh state (installed PWA only)
  const [pullPx, setPullPx] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const pullStartYRef = useRef<number | null>(null);
  const pullActiveRef = useRef(false);
  const pullPxRef = useRef(0);

  // Cold-launch splash
  useEffect(() => {
    if (!isInstalledPwa()) return;
    try {
      if (sessionStorage.getItem(PWA_SPLASH_SHOWN_KEY) === "1") return;
      sessionStorage.setItem(PWA_SPLASH_SHOWN_KEY, "1");
    } catch {
      return;
    }
    setSplashState("visible");
    const tFade = setTimeout(() => setSplashState("fading"), 280);
    const tHide = setTimeout(() => setSplashState("hidden"), 620);
    return () => {
      clearTimeout(tFade);
      clearTimeout(tHide);
    };
  }, []);

  // Тонкая полоска загрузки сверху: стартует при клике по внутренней ссылке и гаснет,
  // когда маршрут сменился (страховочный таймаут 6 с). Текущая страница при этом не размонтируется.
  const routeSafetyRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const routeHideRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const el = e.target as HTMLElement | null;
      const a = el?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a) return;
      if (a.target && a.target !== "_self") return;
      if (a.hasAttribute("download")) return;
      let url: URL;
      try {
        url = new URL(a.href, window.location.origin);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname.startsWith("/api/")) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      if (routeHideRef.current) clearTimeout(routeHideRef.current);
      if (routeSafetyRef.current) clearTimeout(routeSafetyRef.current);
      setRouteLoading(true);
      routeSafetyRef.current = setTimeout(() => setRouteLoading(false), 6000);
    };
    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      if (routeSafetyRef.current) clearTimeout(routeSafetyRef.current);
      if (routeHideRef.current) clearTimeout(routeHideRef.current);
    };
  }, []);

  useEffect(() => {
    if (prevPathRef.current === null) {
      prevPathRef.current = pathname;
      return;
    }
    if (prevPathRef.current === pathname) return;
    prevPathRef.current = pathname;
    if (routeSafetyRef.current) {
      clearTimeout(routeSafetyRef.current);
      routeSafetyRef.current = null;
    }
    // Короткое завершение полоски после перехода.
    routeHideRef.current = setTimeout(() => setRouteLoading(false), 260);
  }, [pathname]);

  // Global light haptic feedback on interactive taps inside installed PWA
  useEffect(() => {
    if (!isInstalledPwa()) return;
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      const interactive = target.closest("button, a, [role='button']");
      if (!interactive) return;
      if ((interactive as HTMLButtonElement).disabled) return;
      const isPrimary = interactive.matches('button[type="submit"], .btn');
      triggerHaptic(isPrimary ? HAPTIC_PRIMARY : HAPTIC_TAP);
    };
    document.addEventListener("click", onClick, { passive: true });
    return () => document.removeEventListener("click", onClick);
  }, []);

  // App icon badge sync on open / focus / online
  useEffect(() => {
    if (!isInstalledPwa()) return;
    void syncAppBadge();
    const onFocus = () => {
      void syncAppBadge();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void syncAppBadge();
      }
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Pull-to-refresh gesture (installed PWA only)
  useEffect(() => {
    if (!isInstalledPwa()) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (window.scrollY > 0) return;
      if (document.querySelector("dialog[open]")) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [data-no-ptr]")) return;
      pullStartYRef.current = e.touches[0].clientY;
      pullActiveRef.current = true;
      pullPxRef.current = 0;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!pullActiveRef.current || pullStartYRef.current === null) return;
      if (window.scrollY > 0) {
        pullActiveRef.current = false;
        pullPxRef.current = 0;
        setPullPx(0);
        return;
      }
      const dy = e.touches[0].clientY - pullStartYRef.current;
      if (dy <= 10) {
        if (pullPxRef.current !== 0) {
          pullPxRef.current = 0;
          setPullPx(0);
        }
        return;
      }
      const damped = Math.min(PULL_MAX_PX, Math.round((dy - 10) * 0.55));
      pullPxRef.current = damped;
      setPullPx(damped);
    };

    const onTouchEnd = () => {
      if (!pullActiveRef.current) return;
      pullActiveRef.current = false;
      pullStartYRef.current = null;
      const distance = pullPxRef.current;
      pullPxRef.current = 0;
      setPullPx(0);

      if (distance >= PULL_THRESHOLD_PX) {
        triggerHaptic(HAPTIC_PRIMARY);
        setRefreshing(true);
        window.dispatchEvent(new CustomEvent(PWA_REFRESH_SNAPSHOT_EVENT));
        router.refresh();
        void syncAppBadge();
        setTimeout(() => setRefreshing(false), 650);
      }
    };

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [router]);

  const showPullPill = refreshing || pullPx > 14;
  const readyToRelease = pullPx >= PULL_THRESHOLD_PX;

  return (
    <>
      {routeLoading && (
        <div
          aria-hidden="true"
          className="no-print pointer-events-none fixed inset-x-0 top-0 z-[70] h-[2.5px] overflow-hidden"
        >
          <div className="pwa-top-bar h-full w-full bg-gradient-to-r from-[#22C55E] via-[#16B364] to-[#0EA66E]" />
        </div>
      )}

      {showPullPill && (
        <div
          aria-live="polite"
          className="no-print pointer-events-none fixed inset-x-0 top-0 z-[65] flex justify-center transition-transform duration-150"
          style={{
            paddingTop: "max(0.75rem, env(safe-area-inset-top))",
            transform: refreshing ? "translateY(8px)" : `translateY(${Math.min(28, Math.round(pullPx * 0.35))}px)`,
          }}
        >
          <div className="flex items-center gap-2 rounded-full border border-emerald-200/80 bg-[#16A34A] px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-emerald-900/20">
            {refreshing ? (
              <>
                <span className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/35 border-t-white" />
                <span>Обновляем…</span>
              </>
            ) : readyToRelease ? (
              <span>↑ Отпустите для обновления</span>
            ) : (
              <span>↓ Потяните для обновления</span>
            )}
          </div>
        </div>
      )}

      {splashState !== "hidden" && (
        <div
          aria-hidden="true"
          className={
            "no-print fixed inset-0 z-[100] flex flex-col items-center justify-center transition-opacity duration-300 " +
            (splashState === "fading" ? "pointer-events-none opacity-0" : "opacity-100")
          }
          style={{
            background: "linear-gradient(135deg, #22C55E 0%, #16B364 52%, #0EA66E 100%)",
          }}
        >
          <img
            src="/icon.svg"
            alt="ГораСчёт"
            className="h-24 w-24 rounded-[28px] shadow-[0_18px_48px_rgba(6,52,29,0.28)]"
          />
          <div className="mt-4 text-2xl font-bold tracking-tight text-white">ГораСчёт</div>
          <div className="mt-1 text-xs font-medium text-emerald-50/85">Учёт рассрочки</div>
        </div>
      )}
    </>
  );
}
