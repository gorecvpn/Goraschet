import { describe, expect, it, vi, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  applyOfflineQueueToSnapshot,
  createOfflineApplicationCreateOp,
  createOfflineClientCreateOp,
  createOfflineContractCreateOp,
  createOfflineDebtorContactOp,
  createOfflineInvestorCreateOp,
  createOfflineProductCreateOp,
  createOfflineSupplierCreateOp,
  fetchWithTimeout,
  findForbiddenSnapshotKeys,
  isNetworkLikeError,
  mapRouteToOfflineUrl,
  parseOfflineTabParam,
  type OfflineSnapshot,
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

describe("offline route mapping (A-to-Z parity)", () => {
  it("maps every cabinet route to its matching /offline tab", () => {
    expect(mapRouteToOfflineUrl("/dashboard")).toBe("/offline");
    expect(mapRouteToOfflineUrl("/today")).toBe("/offline?tab=today");
    expect(mapRouteToOfflineUrl("/debtors")).toBe("/offline?tab=debtors");
    expect(mapRouteToOfflineUrl("/debtors?tab=call")).toBe("/offline?tab=debtors");
    expect(mapRouteToOfflineUrl("/clients/abc")).toBe("/offline?tab=clients");
    expect(mapRouteToOfflineUrl("/contracts")).toBe("/offline?tab=contracts");
    expect(mapRouteToOfflineUrl("/payments")).toBe("/offline?tab=payment");
    expect(mapRouteToOfflineUrl("/calculator")).toBe("/offline?tab=calculator");
    expect(mapRouteToOfflineUrl("/reports")).toBe("/offline?tab=reports");
    expect(mapRouteToOfflineUrl("/profit")).toBe("/offline?tab=profit");
    expect(mapRouteToOfflineUrl("/investors")).toBe("/offline?tab=investors");
    expect(mapRouteToOfflineUrl("/products")).toBe("/offline?tab=products");
    expect(mapRouteToOfflineUrl("/suppliers")).toBe("/offline?tab=suppliers");
    expect(mapRouteToOfflineUrl("/showcase")).toBe("/offline?tab=showcase");
    expect(mapRouteToOfflineUrl("/cashboxes")).toBe("/offline?tab=cashboxes");
    expect(mapRouteToOfflineUrl("/journal")).toBe("/offline?tab=journal");
    expect(mapRouteToOfflineUrl("/staff")).toBe("/offline?tab=staff");
    expect(mapRouteToOfflineUrl("/salary")).toBe("/offline?tab=salary");
    expect(mapRouteToOfflineUrl("/applications")).toBe("/offline?tab=applications");
    expect(mapRouteToOfflineUrl("/reminders")).toBe("/offline?tab=reminders");
    expect(mapRouteToOfflineUrl("/blacklist")).toBe("/offline?tab=blacklist");
    expect(mapRouteToOfflineUrl("/settings")).toBe("/offline?tab=settings");
    expect(mapRouteToOfflineUrl("/developer")).toBe("/offline?tab=developer");
    expect(mapRouteToOfflineUrl("/audit")).toBe("/offline?tab=audit");
    expect(mapRouteToOfflineUrl("/export")).toBe("/offline?tab=export");
    expect(mapRouteToOfflineUrl("/about")).toBe("/offline?tab=about");
  });

  it("parses ?tab= safely for all A-to-Z tabs", () => {
    expect(parseOfflineTabParam("?tab=clients")).toBe("clients");
    expect(parseOfflineTabParam("tab=payment")).toBe("payment");
    expect(parseOfflineTabParam("?tab=investors")).toBe("investors");
    expect(parseOfflineTabParam("?tab=products")).toBe("products");
    expect(parseOfflineTabParam("?tab=unknown")).toBeNull();
    expect(parseOfflineTabParam("")).toBeNull();
  });

  it("detects network-like errors", () => {
    expect(isNetworkLikeError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkLikeError(new Error("Loading chunk 12 failed"))).toBe(true);
    expect(isNetworkLikeError(new Error("validation failed"))).toBe(false);
  });
});

describe("A-to-Z offline optimistic queue projection", () => {
  const baseSnapshot: OfflineSnapshot = {
    orgId: "org1",
    orgName: "Аманат",
    canTakePayments: true,
    syncedAt: "2026-12-21T00:00:00.000Z",
    org: {
      id: "org1",
      name: "Аманат",
      contractPrefix: "Д-",
      defaultMarkupBp: 1500,
      roundTo: 100,
      city: "Грозный",
      phone: null,
      legalName: null,
    },
    clients: [],
    contracts: [],
    cashboxes: [{ id: "b1", name: "Основная", balance: 1000000 }],
    contacts: [],
    products: [],
    suppliers: [],
    applications: [],
    investors: [],
  };

  it("optimistically applies client, contract, debtor contact, product, supplier, application, and investor ops without forbidden snapshot keys", () => {
    const clientOp = createOfflineClientCreateOp({
      fullName: "Ахмед Исаев",
      phone: "+79280001122",
      phone2: "+79280003344",
      workplace: "Стройка",
      guarantor: "Брат +79281112233",
      passport: "9600 123456",
      address: "Грозный",
    });
    const productOp = createOfflineProductCreateOp({
      name: "iPhone 16",
      price: 9000000,
      purchasePrice: 7500000,
      stock: 3,
    });
    const supplierOp = createOfflineSupplierCreateOp({
      name: "ОптТехника",
      phone: "+79285554433",
    });
    const investorOp = createOfflineInvestorCreateOp({
      name: "Руслан Инвестор",
      profitShareBp: 7000,
    });
    const contractOp = createOfflineContractCreateOp({
      clientId: clientOp.payload.localId,
      productId: productOp.payload.localId,
      productName: "iPhone 16",
      price: 9000000,
      purchasePrice: 7500000,
      downPayment: 1000000,
      markupBp: 1500,
      months: 6,
      markupBase: "REMAINDER",
      startDate: "2026-12-21",
      cashboxId: "b1",
      investorId: investorOp.payload.localId,
      supplierId: supplierOp.payload.localId,
    });
    const contactOp = createOfflineDebtorContactOp({
      contractId: contractOp.payload.localId,
      type: "PROMISE",
      text: "Оплатит в пятницу",
      promiseDate: "2026-12-25",
      promiseAmount: 1500000,
    });
    const appOp = createOfflineApplicationCreateOp({
      fullName: "Магомед",
      phone: "+79287778899",
      productName: "MacBook Air",
      price: 11000000,
      downPayment: 2000000,
      termMonths: 10,
    });

    const next = applyOfflineQueueToSnapshot(baseSnapshot, [
      clientOp,
      productOp,
      supplierOp,
      investorOp,
      contractOp,
      contactOp,
      appOp,
    ]);

    expect(next.clients).toHaveLength(1);
    expect(next.clients[0].workplace).toBe("Стройка");
    expect(next.products).toHaveLength(1);
    expect(next.products![0].stock).toBe(2); // decremented by contract_create
    expect(next.suppliers).toHaveLength(1);
    expect(next.investors).toHaveLength(1);
    expect(next.contracts).toHaveLength(1);
    expect(next.contracts[0].investorName).toBe("Руслан Инвестор");
    expect(next.contracts[0].supplierName).toBe("ОптТехника");
    expect(next.contacts).toHaveLength(1);
    expect(next.contacts![0].promiseDate).toBe("2026-12-25");
    expect(next.applications).toHaveLength(1);
    expect(next.cashboxes[0].balance).toBe(2000000); // +10,000₽ downPayment
    // Verify passport from client_create op is NEVER leaked into snapshot
    expect(findForbiddenSnapshotKeys(next)).toEqual([]);
  });
});

describe("service worker v9 offline resilience & immediate activation", () => {
  const sw = fs.readFileSync(path.join(ROOT, "public/sw.js"), "utf8");
  it("uses timeouts, RSC handling and expanded cached cabinet pages", () => {
    expect(sw).toContain('const CACHE = "goraschet-pwa-v16"');
    expect(sw).toContain('const PAGES_CACHE = "goraschet-pages-v16"');
    expect(sw).toContain("AbortController");
    expect(sw).toContain('req.headers.get("RSC")');
    expect(sw).toContain("CLEAR_PAGES_CACHE");
    expect(sw).toContain('url.pathname.startsWith("/api/")');
    expect(sw).toContain("self.skipWaiting()");
    expect(sw).not.toContain("if (!self.registration.active)");
    expect(sw).toContain('"/clients/new"');
    expect(sw).toContain('"/contracts/new"');
    expect(sw).toContain('"/investors"');
    expect(sw).toContain('"/products"');
    expect(sw).toContain('"/reports"');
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
    expect(offSrc).toContain('tab === "investors"');
    expect(offSrc).toContain('tab === "products"');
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

  it("uses real Sberbank .input/.label classes, SVG bell, calculator pills, and smooth tab transition across /offline", () => {
    const offPageSrc = fs.readFileSync(path.join(ROOT, "src/app/offline/page.tsx"), "utf8");
    const clientsSrc = fs.readFileSync(path.join(ROOT, "src/components/offline/OfflineClientsTab.tsx"), "utf8");
    const calcSrc = fs.readFileSync(path.join(ROOT, "src/components/offline/OfflineCalculatorTab.tsx"), "utf8");
    const combined = offPageSrc + "\n" + clientsSrc + "\n" + calcSrc;
    expect(combined).not.toMatch(/className="inp\b/);
    expect(combined).not.toMatch(/className="lbl\b/);
    expect(offPageSrc).not.toContain("🔔");
    expect(clientsSrc).toContain('className="input"');
    expect(clientsSrc).toContain('className="label"');
    expect(offPageSrc).toContain("<CommandPalette");
    expect(fs.readFileSync(path.join(ROOT, "src/components/CommandPalette.tsx"), "utf8")).toContain("Поиск клиентов, договоров, разделов и действий");
    expect(offPageSrc).toContain("NavIcon");
    expect(offPageSrc).toContain("<NotificationBell");
    expect(calcSrc).toContain("<Calculator");
    const sharedCalcSrc = fs.readFileSync(path.join(ROOT, "src/components/Calculator.tsx"), "utf8");
    expect(sharedCalcSrc).toContain("sber-banner");
    expect(sharedCalcSrc).toContain("Оформить договор с этим расчётом");
    const dashSrc = fs.readFileSync(path.join(ROOT, "src/components/offline/OfflineDashboardTab.tsx"), "utf8");
    expect(dashSrc).toContain("<DashboardView");
    const sharedDashSrc = fs.readFileSync(path.join(ROOT, "src/components/views/DashboardView.tsx"), "utf8");
    expect(sharedDashSrc).toContain("sber-banner");
    expect(sharedDashSrc).toContain("BarChart");
    expect(sharedDashSrc).toContain("ForecastChart");
    expect(sharedDashSrc).toContain('accent="mint"');
  });

  it("shares one PaymentReceiptView between online /payments/[id]/receipt and /offline", () => {
    const onlineReceipt = fs.readFileSync(path.join(ROOT, "src/app/(app)/payments/[id]/receipt/page.tsx"), "utf8");
    const offlinePayTab = fs.readFileSync(path.join(ROOT, "src/components/offline/OfflinePaymentsTab.tsx"), "utf8");
    const offlinePage = fs.readFileSync(path.join(ROOT, "src/app/offline/page.tsx"), "utf8");
    const receiptView = fs.readFileSync(path.join(ROOT, "src/components/views/PaymentReceiptView.tsx"), "utf8");
    expect(onlineReceipt).toContain("PaymentReceiptView");
    expect(offlinePayTab).toContain("PaymentReceiptView");
    expect(offlinePayTab).toContain("buildPaymentReceiptFromSnapshot");
    expect(offlinePage).toContain("openPaymentReceipt");
    expect(offlinePage).toContain("/receipt");
    expect(receiptView).toContain("Отправить в WhatsApp");
    expect(receiptView).toContain("К договору");
    expect(receiptView).toContain("PrintButton");
  });
});
