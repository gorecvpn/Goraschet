import { describe, expect, it, vi, beforeEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import sharp from "sharp";
import manifest from "../src/app/manifest";
import {
  PWA_LOCK_DEFAULT_TIMEOUT_MS,
  PWA_LOCK_TIMEOUT_5M_MS,
  shouldAutoLockAfterBackground,
} from "../src/lib/pwaLock";
import {
  SOUND_ENABLED_STORAGE_KEY,
  applyAppBadgeCount,
  clearAppBadgeSafe,
  isSoundEnabled,
  setSoundEnabled,
  triggerHaptic,
} from "../src/lib/pwaFeedback";
import { formatLastEdited, formatMoscowDateTime } from "../src/lib/lastEdited";

const ROOT = path.resolve(__dirname, "..");

describe("PWA Manifest shortcuts, orientation & emerald colors", () => {
  it("declares portrait orientation, vivid emerald colors, and 4 quick-action shortcuts", () => {
    const m = manifest();
    expect(m.orientation).toBe("portrait");
    expect(m.display).toBe("standalone");
    expect(m.theme_color).toBe("#16A34A");
    expect(m.background_color).toBe("#16B364");

    const shortcuts = m.shortcuts ?? [];
    expect(shortcuts).toHaveLength(4);
    expect(shortcuts.map((s) => ({ name: s.name, url: s.url }))).toEqual([
      { name: "Клиенты", url: "/clients" },
      { name: "Оплаты", url: "/payments" },
      { name: "Договоры", url: "/contracts" },
      { name: "Калькулятор", url: "/calculator" },
    ]);
  });
});

describe("Vivid emerald ГС icon assets", () => {
  it("icon.svg uses vivid Sberbank emerald gradient and ГС monogram paths (no teal/dot)", () => {
    const svg = fs.readFileSync(path.join(ROOT, "public/icon.svg"), "utf8");
    expect(svg).toContain("#22C55E");
    expect(svg).toContain("#16B364");
    expect(svg).toContain("#0EA66E");
    expect(svg).not.toContain("#12B5A6");
    expect(svg).not.toContain("<circle");
    // Г path + С arc path
    const paths = svg.match(/<path /g) ?? [];
    expect(paths.length).toBeGreaterThanOrEqual(2);
  });

  it("renders crisp PNG icons with exact required dimensions", async () => {
    const expected: Array<[string, number, number]> = [
      ["public/icons/icon-192.png", 192, 192],
      ["public/icons/icon-512.png", 512, 512],
      ["public/icons/icon-512-maskable.png", 512, 512],
      ["public/icons/apple-touch-icon.png", 180, 180],
    ];
    for (const [rel, w, h] of expected) {
      const meta = await sharp(path.join(ROOT, rel)).metadata();
      expect(meta.width, rel).toBe(w);
      expect(meta.height, rel).toBe(h);
    }
  });
});

describe("Service Worker v3", () => {
  it("bumps cache to goraschet-pwa-v16 and keeps push badge + SKIP_WAITING + Background Sync", () => {
    const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
    expect(sw).toContain('const CACHE = "goraschet-pwa-v16"');
    expect(sw).toContain("setAppBadge");
    expect(sw).toContain("SKIP_WAITING");
    expect(sw).toContain("goraschet-offline-sync");
  });
});

describe("PWA Lock on every open (timeoutMs = 0)", () => {
  it("defaults to immediate lock on every open (0ms) and supports 5m option", () => {
    expect(PWA_LOCK_DEFAULT_TIMEOUT_MS).toBe(0);
    expect(PWA_LOCK_TIMEOUT_5M_MS).toBe(5 * 60 * 1000);
    expect(shouldAutoLockAfterBackground(1000, 1001, 0)).toBe(true);
    expect(shouldAutoLockAfterBackground(1000, 1000, 0)).toBe(true);
    expect(shouldAutoLockAfterBackground(null, 1000, 0)).toBe(false);
    expect(shouldAutoLockAfterBackground(1000, 1000 + 60_000, PWA_LOCK_TIMEOUT_5M_MS)).toBe(false);
    expect(shouldAutoLockAfterBackground(1000, 1000 + PWA_LOCK_TIMEOUT_5M_MS, PWA_LOCK_TIMEOUT_5M_MS)).toBe(true);
  });
});

describe("pwaFeedback helpers", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("reads and writes sound preference safely in browser storage", () => {
    const store = new Map<string, string>();
    vi.stubGlobal("window", {});
    vi.stubGlobal("localStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });

    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(store.get(SOUND_ENABLED_STORAGE_KEY)).toBe("0");
    expect(isSoundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);

    vi.unstubAllGlobals();
  });

  it("calls navigator.vibrate when forced and navigator.setAppBadge / clearAppBadge", async () => {
    const vibrate = vi.fn(() => true);
    const setAppBadge = vi.fn(async () => {});
    const clearAppBadge = vi.fn(async () => {});
    vi.stubGlobal("navigator", { vibrate, setAppBadge, clearAppBadge });

    expect(triggerHaptic(10, true)).toBe(true);
    expect(vibrate).toHaveBeenCalledWith(10);

    await applyAppBadgeCount(4);
    expect(setAppBadge).toHaveBeenCalledWith(4);

    await applyAppBadgeCount(0);
    expect(clearAppBadge).toHaveBeenCalledTimes(1);

    await clearAppBadgeSafe();
    expect(clearAppBadge).toHaveBeenCalledTimes(2);

    vi.unstubAllGlobals();
  });
});

describe("lastEdited formatter", () => {
  it("formats Moscow timestamp and actor cleanly", () => {
    // 2026-12-20T23:15:00.000Z => 21.12.2026 02:15 in Europe/Moscow (UTC+3)
    const dt = new Date("2026-12-20T23:15:00.000Z");
    expect(formatMoscowDateTime(dt)).toBe("21.12.2026 02:15");
    expect(formatLastEdited({ actor: "Исмаил", at: dt })).toBe("Последнее изменение: Исмаил · 21.12.2026 02:15");
    expect(formatLastEdited({ actor: "  ", at: dt })).toBe("Последнее изменение: Система · 21.12.2026 02:15");
    expect(formatLastEdited(null)).toBeNull();
  });
});
