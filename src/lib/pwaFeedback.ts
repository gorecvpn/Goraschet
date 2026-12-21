import { fetchWithTimeout, isInstalledPwa } from "./offlineSyncPure";

export const SOUND_ENABLED_STORAGE_KEY = "goraschet_sound_enabled";
export const PWA_REFRESH_SNAPSHOT_EVENT = "goraschet:pwa-refresh-snapshot";
export const PWA_SPLASH_SHOWN_KEY = "goraschet_splash_shown_v1";

type BadgeNavigator = Navigator & {
  setAppBadge?: (contents?: number) => Promise<void>;
  clearAppBadge?: () => Promise<void>;
};

export function isSoundEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    return localStorage.getItem(SOUND_ENABLED_STORAGE_KEY) !== "0";
  } catch {
    return true;
  }
}

export function setSoundEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SOUND_ENABLED_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // ignore storage errors
  }
}

export const HAPTIC_TAP = 25;
export const HAPTIC_PRIMARY = 35;
export const HAPTIC_SUCCESS: number[] = [30, 35, 45];
export const HAPTIC_ERROR: number[] = [45, 40, 45];

export function triggerHaptic(pattern: number | number[] = HAPTIC_TAP, force = false): boolean {
  if (typeof navigator === "undefined" || typeof navigator.vibrate !== "function") {
    return false;
  }
  if (!force && !isInstalledPwa()) {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(pattern));
  } catch {
    return false;
  }
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!sharedAudioCtx) {
    sharedAudioCtx = new Ctor();
  }
  return sharedAudioCtx;
}

/**
 * Короткий мягкий двухтоновый звук успеха (Web Audio API, без внешних файлов, работает офлайн).
 */
export function playSuccessSound(): boolean {
  if (!isSoundEnabled()) return false;
  try {
    const ctx = getAudioContext();
    if (!ctx) return false;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const notes: Array<{ freq: number; start: number; dur: number }> = [
      { freq: 1046.5, start: now, dur: 0.14 }, // C6
      { freq: 1318.5, start: now + 0.09, dur: 0.2 }, // E6
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(n.freq, n.start);
      gain.gain.setValueAtTime(0.0001, n.start);
      gain.gain.exponentialRampToValueAtTime(0.07, n.start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(n.start);
      osc.stop(n.start + n.dur + 0.02);
    }
    return true;
  } catch {
    return false;
  }
}

export async function clearAppBadgeSafe(): Promise<void> {
  if (typeof navigator === "undefined") return;
  const nav = navigator as BadgeNavigator;
  if (typeof nav.clearAppBadge === "function") {
    try {
      await nav.clearAppBadge();
    } catch {
      // ignore unsupported or denied badge errors
    }
  }
}

export async function applyAppBadgeCount(count: number): Promise<void> {
  if (typeof navigator === "undefined") return;
  const nav = navigator as BadgeNavigator;
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  try {
    if (safeCount > 0 && typeof nav.setAppBadge === "function") {
      await nav.setAppBadge(safeCount);
    } else if (safeCount === 0 && typeof nav.clearAppBadge === "function") {
      await nav.clearAppBadge();
    }
  } catch {
    // ignore badge errors
  }
}

export async function syncAppBadge(): Promise<number | null> {
  if (!isInstalledPwa()) return null;
  if (typeof navigator !== "undefined" && !navigator.onLine) return null;
  try {
    const res = await fetchWithTimeout("/api/reminders/badge", {
      credentials: "same-origin",
      cache: "no-store",
    }, 8000);
    if (!res.ok) return null;
    const data = (await res.json()) as { count?: unknown };
    const count = typeof data.count === "number" ? Math.max(0, Math.floor(data.count)) : 0;
    await applyAppBadgeCount(count);
    return count;
  } catch {
    return null;
  }
}
