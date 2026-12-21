import { describe, expect, it, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  fetchWithTimeout,
  isNetworkLikeError,
  mapRouteToOfflineUrl,
  parseOfflineTabParam,
} from "../src/lib/offlineSyncPure";

const ROOT = path.join(__dirname, "..");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("fetchWithTimeout", () => {
  it("aborts a hanging request after the timeout without blocking", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_input: unknown, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    );
    const started = Date.now();
    await expect(fetchWithTimeout("/api/offline/snapshot", {}, 50)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2000);
  });

  it("returns a normal response and clears the timer", async () => {
    const ok = new Response("{}", { status: 200 });
    vi.stubGlobal("fetch", vi.fn(async () => ok));
    const res = await fetchWithTimeout("/api/offline/snapshot", {}, 5000);
    expect(res.status).toBe(200);
  });

  it("respects an already aborted external signal", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_input: unknown, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            if (init?.signal?.aborted) reject(new Error("aborted"));
            init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
          }),
      ),
    );
    const ac = new AbortController();
    ac.abort();
    await expect(fetchWithTimeout("/x", { signal: ac.signal }, 5000)).rejects.toThrow();
  });
});

describe("offline route mapping", () => {
  it("maps cabinet routes to /offline tabs", () => {
    expect(mapRouteToOfflineUrl("/debtors")).toBe("/offline?tab=debtors");
    expect(mapRouteToOfflineUrl("/debtors?tab=call")).toBe("/offline?tab=debtors");
    expect(mapRouteToOfflineUrl("/clients/abc")).toBe("/offline?tab=clients");
    expect(mapRouteToOfflineUrl("/contracts")).toBe("/offline?tab=contracts");
    expect(mapRouteToOfflineUrl("/payments")).toBe("/offline?tab=payment");
    expect(mapRouteToOfflineUrl("/calculator")).toBe("/offline?tab=calculator");
    expect(mapRouteToOfflineUrl("/cashboxes")).toBe("/offline?tab=more");
    expect(mapRouteToOfflineUrl("/blacklist")).toBe("/offline?tab=more");
    expect(mapRouteToOfflineUrl("/dashboard")).toBe("/offline");
    expect(mapRouteToOfflineUrl("/settings")).toBe("/offline");
  });

  it("parses ?tab= safely", () => {
    expect(parseOfflineTabParam("?tab=clients")).toBe("clients");
    expect(parseOfflineTabParam("tab=payment")).toBe("payment");
    expect(parseOfflineTabParam("?tab=unknown")).toBeNull();
    expect(parseOfflineTabParam("")).toBeNull();
  });

  it("detects network-like errors", () => {
    expect(isNetworkLikeError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkLikeError(new Error("Loading chunk 12 failed"))).toBe(true);
    expect(isNetworkLikeError(new Error("validation failed"))).toBe(false);
  });
});

describe("service worker v7 offline resilience & immediate activation", () => {
  const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  it("uses timeouts, RSC handling and cached cabinet pages", () => {
    expect(sw).toContain('const CACHE = "goraschet-pwa-v7"');
    expect(sw).toContain('const PAGES_CACHE = "goraschet-pages-v7"');
    expect(sw).toContain("AbortController");
    expect(sw).toContain('req.headers.get("RSC")');
    expect(sw).toContain("CLEAR_PAGES_CACHE");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).not.toContain("if (!self.registration.active)");
    expect(sw).toContain('"/clients/new"');
    expect(sw).toContain('"/contracts/new"');
  });

  it("never redirects online users to /offline in error boundary", () => {
    const errSrc = fs.readFileSync(path.join(ROOT, "src/app/(app)/error.tsx"), "utf8");
    expect(errSrc).toContain("!navigator.onLine");
    expect(errSrc).not.toContain("if (offline || isNetworkLikeError(error))");
  });

  it("rebuilds /offline as a 100% online Sberbank cabinet copy without alien offline labels", () => {
    const offSrc = fs.readFileSync(path.join(ROOT, "src/app/offline/page.tsx"), "utf8");
    expect(offSrc).not.toContain("· Офлайн");
    expect(offSrc).not.toContain("В кабинет");
    expect(offSrc).not.toContain("(офлайн)");
    expect(offSrc).toContain('tab === "dashboard"');
    expect(offSrc).toContain('tab === "debtors"');
    expect(offSrc).toContain("ГораСчёт");
  });

  it("enables Next.js dynamic router cache staleTimes and Link prefetch for fast tabs", () => {
    const nextCfg = fs.readFileSync(path.join(ROOT, "next.config.ts"), "utf8");
    const navLinkSrc = fs.readFileSync(path.join(ROOT, "src/components/NavLink.tsx"), "utf8");
    expect(nextCfg).toContain("staleTimes");
    expect(navLinkSrc).toContain("prefetch={true}");
  });

  it("removes the (app) loading skeleton so navigation keeps the current page visible", () => {
    expect(fs.existsSync(path.join(ROOT, "src/app/(app)/loading.tsx"))).toBe(false);
    const layout = fs.readFileSync(path.join(ROOT, "src/app/(app)/layout.tsx"), "utf8");
    expect(layout).not.toContain("page-enter");
  });

  it("uses real Sberbank .input/.label classes, SVG bell, calculator pills, and smooth tab transition in /offline", () => {
    const offSrc = fs.readFileSync(path.join(ROOT, "src/app/offline/page.tsx"), "utf8");
    expect(offSrc).not.toMatch(/className="inp\b/);
    expect(offSrc).not.toMatch(/className="lbl\b/);
    expect(offSrc).not.toContain("🔔");
    expect(offSrc).toContain('className="input');
    expect(offSrc).toContain('className="label"');
    expect(offSrc).toContain("SearchBox");
    expect(offSrc).toContain("от остатка");
    expect(offSrc).toContain("от цены");
    expect(offSrc).toContain("за весь срок");
    expect(offSrc).toContain("offline-tab-enter");
    expect(offSrc).toContain("M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9");
  });
});
