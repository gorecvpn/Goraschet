import { describe, expect, it } from "vitest";
import {
  applyPendingPaymentsToCashboxes,
  applyPendingPaymentsToContracts,
  computeRetryBackoffMs,
  createOfflinePaymentOp,
  extractNextStaticAssets,
  dedupeQueueByOpId,
  detectInstalledPwa,
  reconcileSyncResults,
  type OfflineCashbox,
  type OfflineContract,
  type OfflineQueueItem,
} from "../src/lib/offlineSyncPure";
import { calcContract } from "../src/lib/money";

describe("PWA offline gating (detectInstalledPwa)", () => {
  it("returns false in a regular browser tab or SSR", () => {
    expect(detectInstalledPwa(null)).toBe(false);
    expect(detectInstalledPwa(undefined)).toBe(false);
    expect(
      detectInstalledPwa({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: false },
      }),
    ).toBe(false);
  });

  it("returns true for display-mode: standalone", () => {
    expect(
      detectInstalledPwa({
        matchMedia: (q) => ({ matches: q === "(display-mode: standalone)" }),
      }),
    ).toBe(true);
  });

  it("returns true for display-mode: fullscreen", () => {
    expect(
      detectInstalledPwa({
        matchMedia: (q) => ({ matches: q === "(display-mode: fullscreen)" }),
      }),
    ).toBe(true);
  });

  it("returns true for iOS navigator.standalone === true", () => {
    expect(
      detectInstalledPwa({
        matchMedia: () => ({ matches: false }),
        navigator: { standalone: true },
      }),
    ).toBe(true);
  });
});

describe("Offline payment queue creation & validation", () => {
  it("creates a valid pending payment op with unique opId", () => {
    const op = createOfflinePaymentOp({
      contractId: "c1",
      cashboxId: "b1",
      amount: 500000,
      paidAt: "2026-12-21",
      comment: "Наличные",
      contractNumber: 12,
      clientName: "Иван Иванов",
      cashboxName: "Основная",
    });
    expect(op.opId.length).toBeGreaterThan(0);
    expect(op.type).toBe("payment");
    expect(op.status).toBe("pending");
    expect(op.payload).toEqual({
      contractId: "c1",
      cashboxId: "b1",
      amount: 500000,
      paidAt: "2026-12-21",
      comment: "Наличные",
    });
    expect(op.meta?.contractNumber).toBe(12);
  });

  it("rejects invalid amount, date, or missing ids", () => {
    expect(() =>
      createOfflinePaymentOp({ contractId: "", cashboxId: "b1", amount: 1000, paidAt: "2026-12-21" }),
    ).toThrow();
    expect(() =>
      createOfflinePaymentOp({ contractId: "c1", cashboxId: "b1", amount: 0, paidAt: "2026-12-21" }),
    ).toThrow();
    expect(() =>
      createOfflinePaymentOp({ contractId: "c1", cashboxId: "b1", amount: -100, paidAt: "2026-12-21" }),
    ).toThrow();
    expect(() =>
      createOfflinePaymentOp({ contractId: "c1", cashboxId: "b1", amount: 1000, paidAt: "21.12.2026" }),
    ).toThrow();
  });

  it("deduplicates queue items by opId", () => {
    const a = createOfflinePaymentOp({ opId: "same-id", contractId: "c1", cashboxId: "b1", amount: 10000, paidAt: "2026-12-21" });
    const b = createOfflinePaymentOp({ opId: "same-id", contractId: "c1", cashboxId: "b1", amount: 20000, paidAt: "2026-12-21" });
    const c = createOfflinePaymentOp({ opId: "other-id", contractId: "c1", cashboxId: "b1", amount: 30000, paidAt: "2026-12-21" });
    const deduped = dedupeQueueByOpId([a, b, c]);
    expect(deduped).toHaveLength(2);
    expect(deduped[0].type === "payment" ? deduped[0].payload.amount : 0).toBe(10000);
    expect(deduped[1].opId).toBe("other-id");
  });
});

describe("Optimistic balance calculations", () => {
  const baseContracts: OfflineContract[] = [
    {
      id: "c1",
      number: 1,
      clientId: "cl1",
      clientName: "Али",
      clientPhone: "+79990001122",
      productName: "iPhone",
      status: "ACTIVE",
      totalAmount: 1000000,
      paidAmount: 200000,
      remainingAmount: 800000,
      monthlyPayment: 200000,
      nextDueDate: "2026-12-10",
      nextDueAmount: 200000,
      isOverdue: true,
      overdueAmount: 200000,
      daysOverdue: 11,
    },
  ];

  const baseCashboxes: OfflineCashbox[] = [{ id: "b1", name: "Касса 1", balance: 1500000 }];

  it("reduces contract remaining/overdue and increases cashbox balance for pending ops only", () => {
    const q: OfflineQueueItem[] = [
      createOfflinePaymentOp({ opId: "op-1", contractId: "c1", cashboxId: "b1", amount: 200000, paidAt: "2026-12-21" }),
      {
        ...createOfflinePaymentOp({ opId: "op-err", contractId: "c1", cashboxId: "b1", amount: 100000, paidAt: "2026-12-21" }),
        status: "error",
        error: "failed",
      },
    ];

    const updatedContracts = applyPendingPaymentsToContracts(baseContracts, q);
    expect(updatedContracts[0].remainingAmount).toBe(600000);
    expect(updatedContracts[0].paidAmount).toBe(400000);
    expect(updatedContracts[0].overdueAmount).toBe(0);
    expect(updatedContracts[0].isOverdue).toBe(false);
    expect(updatedContracts[0].daysOverdue).toBe(0);
    // original is not mutated
    expect(baseContracts[0].remainingAmount).toBe(800000);

    const updatedBoxes = applyPendingPaymentsToCashboxes(baseCashboxes, q);
    expect(updatedBoxes[0].balance).toBe(1700000);
    expect(baseCashboxes[0].balance).toBe(1500000);
  });
});

describe("Sync result reconciliation (idempotency & errors)", () => {
  it("removes applied and duplicate ops, marks errored ops, and keeps untouched ops", () => {
    const q: OfflineQueueItem[] = [
      createOfflinePaymentOp({ opId: "op-applied", contractId: "c1", cashboxId: "b1", amount: 10000, paidAt: "2026-12-21" }),
      createOfflinePaymentOp({ opId: "op-dup", contractId: "c1", cashboxId: "b1", amount: 20000, paidAt: "2026-12-21" }),
      createOfflinePaymentOp({ opId: "op-err", contractId: "c1", cashboxId: "b1", amount: 30000, paidAt: "2026-12-21" }),
      createOfflinePaymentOp({ opId: "op-untouched", contractId: "c1", cashboxId: "b1", amount: 40000, paidAt: "2026-12-21" }),
    ];

    const summary = reconcileSyncResults(q, [
      { opId: "op-applied", status: "applied", paymentId: "p1" },
      { opId: "op-dup", status: "duplicate", paymentId: "p0" },
      { opId: "op-err", status: "error", error: "Договор закрыт" },
    ]);

    expect(summary.appliedCount).toBe(1);
    expect(summary.duplicateCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.removedOpIds).toEqual(["op-applied", "op-dup"]);
    expect(summary.remainingQueue).toHaveLength(2);
    expect(summary.remainingQueue[0]).toMatchObject({
      opId: "op-err",
      status: "error",
      error: "Договор закрыт",
    });
    expect(summary.remainingQueue[1]).toMatchObject({
      opId: "op-untouched",
      status: "pending",
    });
  });
});

describe("Offline Murabaha calculator math", () => {
  it("matches ГораСчёт calcContract with 15% markup on remainder over full term", () => {
    const res = calcContract({
      price: 5000000,
      downPayment: 1000000,
      termMonths: 6,
      markupBp: 1500,
      period: "TERM",
      base: "REMAINDER",
      roundTo: 100,
    });
    expect(res.markup).toBe(600000);
    expect(res.total).toBe(5600000);
    expect(res.financed).toBe(4600000);
    expect(res.monthly).toBe(766700);
    expect(res.lastPayment).toBe(766500);
  });
});

describe("Exponential backoff with jitter", () => {
  it("grows exponentially and caps at maxMs", () => {
    const fixedMid = () => 0.5;
    expect(computeRetryBackoffMs(0, { baseMs: 2000, maxMs: 60_000, random: fixedMid })).toBe(2000);
    expect(computeRetryBackoffMs(1, { baseMs: 2000, maxMs: 60_000, random: fixedMid })).toBe(4000);
    expect(computeRetryBackoffMs(2, { baseMs: 2000, maxMs: 60_000, random: fixedMid })).toBe(8000);
    expect(computeRetryBackoffMs(10, { baseMs: 2000, maxMs: 60_000, random: fixedMid })).toBe(60_000);
  });

  it("applies bounded jitter around base backoff", () => {
    const min = computeRetryBackoffMs(1, { baseMs: 2000, maxMs: 60_000, jitterRatio: 0.25, random: () => 0 });
    const max = computeRetryBackoffMs(1, { baseMs: 2000, maxMs: 60_000, jitterRatio: 0.25, random: () => 1 });
    expect(min).toBe(3000);
    expect(max).toBe(5000);
  });
});

describe("Service worker /offline HTML static asset extraction", () => {
  it("extracts unique /_next/static JS and CSS assets from rendered HTML", () => {
    const html = `
      <link rel="stylesheet" href="/_next/static/css/abc123.css"/>
      <script src="/_next/static/chunks/webpack-111.js"></script>
      <script src="/_next/static/chunks/app/offline/page-222.js"></script>
      <script src="/_next/static/chunks/webpack-111.js"></script>
    `;
    expect(extractNextStaticAssets(html)).toEqual([
      "/_next/static/css/abc123.css",
      "/_next/static/chunks/webpack-111.js",
      "/_next/static/chunks/app/offline/page-222.js",
    ]);
  });
});
