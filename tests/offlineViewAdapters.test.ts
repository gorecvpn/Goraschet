import { describe, it, expect } from "vitest";
import type { OfflineSnapshot } from "../src/lib/offlineSyncPure";
import {
  buildCalendarItemsFromSnapshot,
  buildClientRowsFromSnapshot,
  buildContractRowsFromSnapshot,
  buildDashboardViewPropsFromSnapshot,
  buildDebtorDataFromSnapshot,
  buildPaymentDeskFromSnapshot,
  buildPaymentReceiptFromSnapshot,
  buildPaymentRowsFromSnapshot,
} from "../src/lib/offlineViewAdapters";

function makeSnapshot(): OfflineSnapshot {
  return {
    orgId: "org-1",
    orgName: "Тест Рассрочка",
    canTakePayments: true,
    syncedAt: "2026-12-21T06:00:00.000Z",
    user: { name: "Исмаил Исмаилов", role: "OWNER" },
    org: {
      id: "org-1",
      name: "Тест Рассрочка",
      contractPrefix: "Д-",
      defaultMarkupBp: 1500,
      roundTo: 100,
      city: "Москва",
      phone: "+79991112233",
      legalName: "ИП Тест",
    },
    permissions: {
      canTakePayments: true,
      canManageContracts: true,
      canSeeFinance: true,
      isOwner: true,
      blacklistEnabled: true,
      whatsappConfigured: true,
      telegramBackupEnabled: true,
    },
    clients: [
      {
        id: "cl-1",
        fullName: "Ахмед Алиев",
        phone: "79991112233",
        address: "Грозный",
        guarantor: "Муса",
        createdAt: "2026-10-01T10:00:00.000Z",
      },
      {
        id: "cl-2",
        fullName: "Руслан Хасанов",
        phone: "79994445566",
        createdAt: "2026-11-01T10:00:00.000Z",
      },
    ],
    contracts: [
      {
        id: "co-1",
        number: 101,
        clientId: "cl-1",
        clientName: "Ахмед Алиев",
        clientPhone: "79991112233",
        productName: "iPhone 16",
        status: "ACTIVE",
        totalAmount: 12000000,
        paidAmount: 4000000,
        remainingAmount: 8000000,
        monthlyPayment: 2000000,
        nextDueDate: "2026-12-21",
        nextDueAmount: 2000000,
        isOverdue: true,
        overdueAmount: 2000000,
        daysOverdue: 12,
        price: 10000000,
        markup: 2000000,
        startDate: "2026-10-01",
        schedule: [
          { dueDate: "2026-12-09", amount: 2000000, paidAmount: 0 },
          { dueDate: "2026-12-21", amount: 2000000, paidAmount: 0 },
          { dueDate: "2027-01-21", amount: 2000000, paidAmount: 0 },
        ],
      },
      {
        id: "co-2",
        number: 102,
        clientId: "cl-2",
        clientName: "Руслан Хасанов",
        clientPhone: "79994445566",
        productName: "MacBook Air",
        status: "ACTIVE",
        totalAmount: 15000000,
        paidAmount: 5000000,
        remainingAmount: 10000000,
        monthlyPayment: 2500000,
        nextDueDate: "2027-01-10",
        nextDueAmount: 2500000,
        isOverdue: true,
        overdueAmount: 2500000,
        daysOverdue: 45,
        price: 12000000,
        markup: 3000000,
        startDate: "2026-09-10",
        schedule: [
          { dueDate: "2026-11-06", amount: 2500000, paidAmount: 0 },
        ],
      },
    ],
    cashboxes: [
      { id: "cb-1", name: "Основная касса", balance: 5000000 },
    ],
    cashboxTransactions: [
      { id: "tx-1", cashboxId: "cb-1", type: "EXPENSE", amount: -100000, note: "Аренда", date: "2026-12-05" },
    ],
    blacklist: [
      { id: "bl-1", fullName: "Руслан Хасанов", phone: "79994445566", reason: "Просрочка", createdAt: "2026-12-01" },
    ],
    recentPayments: [
      {
        id: "pay-1",
        contractId: "co-1",
        contractNumber: 101,
        clientName: "Ахмед Алиев",
        amount: 2000000,
        date: "2026-12-10",
        cashboxId: "cb-1",
        cashboxName: "Основная касса",
        kind: "REGULAR",
      },
    ],
    contacts: [
      {
        id: "cnt-1",
        contractId: "co-1",
        type: "PROMISE",
        text: "Обещал завтра",
        promiseDate: "2026-12-15",
        promiseAmount: 2000000,
        createdAt: "2026-12-14",
      },
    ],
    suppliers: [{ id: "sup-1", name: "Поставщик", phone: null, notes: null, debt: 500000 }],
    investors: [
      {
        id: "inv-1",
        name: "Инвестор",
        phone: null,
        email: null,
        profitShareBp: 5000,
        paused: false,
        autoReinvestProfit: false,
        autoReinvestReturns: false,
        notes: null,
        invested: 1000000,
        activePortfolio: 600000,
        contractsCount: 1,
      },
    ],
    auditLogs: [
      { id: "au-1", userName: "Исмаил", action: "CREATE", entity: "Payment", entityId: "pay-1", createdAt: "2026-12-10T12:00:00.000Z" },
    ],
  };
}

describe("offlineViewAdapters (unified online/offline view props)", () => {
  it("builds DashboardViewProps accurately from snapshot", () => {
    const snap = makeSnapshot();
    const props = buildDashboardViewPropsFromSnapshot(snap, "2026-12-21");

    expect(props.firstName).toBe("Исмаил");
    expect(props.orgName).toBe("Тест Рассрочка");
    expect(props.activeCount).toBe(2);
    expect(props.portfolio).toBe(18000000);
    expect(props.overdue).toBe(4500000);
    expect(props.cash).toBe(5000000);
    expect(props.expMonth).toBe(100000);
    expect(props.monthCollected).toBe(2000000);
    expect(props.withdraw.availableToWithdraw).toBe(5000000 - 500000 - 400000);
    expect(props.series).toHaveLength(12);
    expect(props.forecast).toHaveLength(6);
    expect(props.dueTodayCount).toBe(1);
    expect(props.dueTodayItems[0].contractId).toBe("co-1");
    expect(props.riskyDebtors).toHaveLength(2);
    expect(props.riskyDebtors.find((d) => d.contractId === "co-1")?.badge?.text).toBe("Нарушил обещание");
  });

  it("builds ClientRow[] with blacklist, guarantor, and debt sums", () => {
    const rows = buildClientRowsFromSnapshot(makeSnapshot(), "https://goraschet.ru");
    expect(rows).toHaveLength(2);
    const cl1 = rows.find((r) => r.id === "cl-1")!;
    const cl2 = rows.find((r) => r.id === "cl-2")!;
    expect(cl1.blacklisted).toBe(false);
    expect(cl1.guarantor).toBe(true);
    expect(cl1.remaining).toBe(8000000);
    expect(cl2.blacklisted).toBe(true);
    expect(cl2.guarantor).toBe(false);
  });

  it("builds ContractRow[] with contractPrefix and status labels", () => {
    const rows = buildContractRowsFromSnapshot(makeSnapshot());
    expect(rows).toHaveLength(2);
    expect(rows[0].number).toBe("Д-101");
    expect(rows[0].status).toBe("ACTIVE");
    expect(rows[0].overdueAmount).toBe(2000000);
  });

  it("builds PaymentRow[] and CalendarScheduleItem[] with filtering", () => {
    const snap = makeSnapshot();
    const rows = buildPaymentRowsFromSnapshot(snap, { from: "2026-12-01", to: "2026-12-31", cashboxId: "cb-1" });
    expect(rows).toHaveLength(1);
    expect(rows[0].contractNumber).toBe("Д-101");
    expect(rows[0].lastEdited).toContain("Исмаил");

    const empty = buildPaymentRowsFromSnapshot(snap, { from: "2026-11-01", to: "2026-11-30" });
    expect(empty).toHaveLength(0);

    const calDec = buildCalendarItemsFromSnapshot(snap, "2026-12");
    expect(calDec).toHaveLength(2);
    const calJan = buildCalendarItemsFromSnapshot(snap, "2027-01");
    expect(calJan).toHaveLength(1);
  });

  it("builds DebtorRow[] and 4 overdue buckets", () => {
    const data = buildDebtorDataFromSnapshot(makeSnapshot(), "2026-12-21");
    expect(data.totalOverdue).toBe(4500000);
    expect(data.buckets).toEqual([
      { label: "1–7 дн.", sum: 0 },
      { label: "8–30 дн.", sum: 2000000 },
      { label: "31–90 дн.", sum: 2500000 },
      { label: "90+ дн.", sum: 0 },
    ]);
    const r1 = data.rows.find((r) => r.id === "co-1")!;
    const r2 = data.rows.find((r) => r.id === "co-2")!;
    expect(r1.inBroken).toBe(true);
    expect(r1.inToday).toBe(true);
    expect(r2.inNoContact).toBe(true);
  });

  it("builds PaymentReceiptData for both server and local offline payments", () => {
    const snap = makeSnapshot();
    const fixedNow = new Date("2026-12-21T10:15:00Z");

    const receipt = buildPaymentReceiptFromSnapshot(snap, "pay-1", fixedNow);
    expect(receipt).not.toBeNull();
    expect(receipt!.orgName).toBe("Тест Рассрочка");
    expect(receipt!.receiptNumber).toBe("PAY-1");
    expect(receipt!.amount).toBe(2000000);
    expect(receipt!.contractNumberLabel).toBe("Д-101");
    expect(receipt!.contractStartDateLabel).toBe("01.10.2026");
    expect(receipt!.clientName).toBe("Ахмед Алиев");
    expect(receipt!.clientPhone).toBe("79991112233");
    expect(receipt!.productName).toBe("iPhone 16");
    expect(receipt!.paymentKindLabel).toBe("Платёж");
    expect(receipt!.paymentDateLabel).toBe("10.12.2026");
    expect(receipt!.cashboxName).toBe("Основная касса");
    expect(receipt!.receiverName).toBe("Исмаил");
    expect(receipt!.remainingAmount).toBe(8000000);

    // Local offline payment uses snapshot.user.name when userName is omitted
    const snapWithLocal = {
      ...snap,
      recentPayments: [
        {
          id: "local-pay-12345678abcd",
          contractId: "co-1",
          contractNumber: 101,
          clientName: "Ахмед Алиев",
          amount: 500000,
          date: "2026-12-21",
          cashboxId: "cb-1",
          cashboxName: "Основная касса",
          kind: "DOWN_PAYMENT",
          note: null,
        },
        ...(snap.recentPayments ?? []),
      ],
    };
    const localReceipt = buildPaymentReceiptFromSnapshot(snapWithLocal, "local-pay-12345678abcd", fixedNow);
    expect(localReceipt).not.toBeNull();
    expect(localReceipt!.receiptNumber).toBe("5678ABCD");
    expect(localReceipt!.paymentKindLabel).toBe("Первый взнос");
    expect(localReceipt!.receiverName).toBe("Исмаил Исмаилов");

    // Unknown payment returns null
    expect(buildPaymentReceiptFromSnapshot(snap, "missing-id", fixedNow)).toBeNull();
  });

  it("buildPaymentDeskFromSnapshot sorts overdue -> dueToday -> upcoming and builds schedule preview", () => {
    const snap = makeSnapshot();
    snap.contracts.push(
      {
        id: "co-today",
        number: 102,
        clientId: "cl-1",
        clientName: "Борис Сегодня",
        clientPhone: "79001112233",
        productName: "Ноутбук",
        status: "ACTIVE",
        totalAmount: 3000000,
        paidAmount: 0,
        remainingAmount: 3000000,
        monthlyPayment: 1000000,
        nextDueDate: "2026-12-21",
        nextDueAmount: 1000000,
        isOverdue: false,
        overdueAmount: 0,
        daysOverdue: 0,
        schedule: [
          { dueDate: "2026-12-21", amount: 1000000, paidAmount: 0 },
          { dueDate: "2027-01-21", amount: 1000000, paidAmount: 0 },
        ],
      },
      {
        id: "co-future",
        number: 103,
        clientId: "cl-1",
        clientName: "Виктор Будущий",
        clientPhone: "79004445566",
        productName: "Планшет",
        status: "ACTIVE",
        totalAmount: 2000000,
        paidAmount: 0,
        remainingAmount: 2000000,
        monthlyPayment: 500000,
        nextDueDate: "2027-03-21",
        nextDueAmount: 500000,
        isOverdue: false,
        overdueAmount: 0,
        daysOverdue: 0,
        schedule: [
          { dueDate: "2027-03-21", amount: 500000, paidAmount: 0 },
          { dueDate: "2027-04-21", amount: 500000, paidAmount: 0 },
        ],
      },
    );
    const desk = buildPaymentDeskFromSnapshot(snap, "2026-12-21");
    expect(desk.map((d) => d.id)).toEqual(["co-2", "co-1", "co-today", "co-future"]);
    expect(desk[0].overdue).toBeGreaterThan(0);
    expect(desk[2].dueToday).toBe(true);
    expect(desk[2].nearest).toBe(1000000);
    expect(desk[3].upcoming).toEqual([
      { date: "2027-03-21", left: 500000 },
      { date: "2027-04-21", left: 500000 },
    ]);
    expect(desk[3].search).toContain("планшет");
    expect(desk[3].search).toContain("79004445566");
  });
});
