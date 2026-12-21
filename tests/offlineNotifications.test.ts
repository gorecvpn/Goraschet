import { describe, expect, it } from "vitest";
import { buildOfflineNotifications } from "../src/lib/offlineNotifications";
import type { OfflineSnapshot } from "../src/lib/offlineSyncPure";

function makeSnapshot(overrides: Partial<OfflineSnapshot> = {}): OfflineSnapshot {
  return {
    orgId: "org-1",
    orgName: "Аманат Финанс",
    canTakePayments: true,
    syncedAt: "2026-12-21T06:00:00.000Z",
    user: { name: "Ахмед", role: "OWNER" },
    org: {
      id: "org-1",
      name: "Аманат Финанс",
      contractPrefix: "№",
      defaultMarkupBp: 3000,
      roundTo: 100,
      city: null,
      phone: null,
      legalName: null,
      reminderBeforeDays: 3,
    },
    permissions: {
      canTakePayments: true,
      canManageContracts: true,
      canSeeFinance: true,
      isOwner: true,
      blacklistEnabled: true,
      whatsappConfigured: false,
      telegramBackupEnabled: false,
    },
    clients: [],
    contracts: [
      {
        id: "c-overdue",
        number: 101,
        clientId: "cl-1",
        clientName: "Иван Петров",
        clientPhone: "+79001112233",
        productName: "iPhone 15",
        status: "ACTIVE",
        totalAmount: 10000000,
        paidAmount: 2000000,
        remainingAmount: 8000000,
        monthlyPayment: 1000000,
        nextDueDate: "2026-12-18",
        nextDueAmount: 1000000,
        isOverdue: true,
        overdueAmount: 1000000,
        daysOverdue: 3,
        schedule: [
          { dueDate: "2026-12-18", amount: 1000000, paidAmount: 0 },
          { dueDate: "2026-12-21", amount: 1000000, paidAmount: 0 },
          { dueDate: "2026-12-23", amount: 1000000, paidAmount: 0 },
        ],
      },
    ],
    cashboxes: [],
    contacts: [
      {
        id: "log-1",
        contractId: "c-overdue",
        type: "PROMISE",
        text: "Обещал принести вечером",
        promiseDate: "2026-12-21",
        promiseAmount: 500000,
        createdAt: "2026-12-20T12:00:00.000Z",
      },
    ],
    applications: [
      {
        id: "app-1",
        source: "SITE",
        status: "NEW",
        fullName: "Магомед Алиев",
        phone: "+79009998877",
        monthlyIncome: null,
        address: null,
        workplace: null,
        productName: "Samsung S25",
        price: 8000000,
        downPayment: 1000000,
        termMonths: 6,
        markupBp: 3000,
        markup: 2100000,
        monthly: 1516667,
        score: null,
        note: null,
        createdAt: "2026-12-21T05:00:00.000Z",
      },
    ],
    recentPayments: [
      {
        id: "pay-1",
        contractId: "c-overdue",
        contractNumber: 101,
        clientName: "Иван Петров",
        amount: 500000,
        date: "2026-12-21",
        cashboxName: "Основная",
        kind: "REGULAR",
      },
    ],
    ...overrides,
  };
}

describe("buildOfflineNotifications", () => {
  it("builds overdue, due_today (schedule + promise), upcoming, application, and payment notifications", () => {
    const snap = makeSnapshot();
    const res = buildOfflineNotifications(snap, 3, new Date(Date.UTC(2026, 11, 21)));

    expect(res.counts.overdue).toBe(1);
    expect(res.counts.dueToday).toBe(2); // schedule due today + promise today
    expect(res.counts.upcoming).toBe(1);
    expect(res.counts.applications).toBe(1);
    expect(res.counts.payments).toBe(1);
    expect(res.items.find((i) => i.kind === "overdue")?.href).toBe("/contracts/c-overdue");
    expect(res.items.find((i) => i.kind === "application")?.href).toBe("/applications");
    expect(res.items.some((i) => i.id.startsWith("promise:"))).toBe(true);
  });

  it("hides applications and payments for COLLECTOR role", () => {
    const snap = makeSnapshot({ user: { name: "Сборщик", role: "COLLECTOR" } });
    const res = buildOfflineNotifications(snap, 3, new Date(Date.UTC(2026, 11, 21)));

    expect(res.counts.applications).toBe(0);
    expect(res.counts.payments).toBe(0);
    expect(res.counts.overdue).toBe(1);
  });
});
