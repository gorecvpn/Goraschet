import { describe, it, expect } from "vitest";
import {
  applyOfflineQueueToSnapshot,
  createOfflineBlacklistAddOp,
  createOfflineCashboxTxOp,
  createOfflineClientCreateOp,
  createOfflineClientUpdateOp,
  createOfflineContractCreateOp,
  createOfflinePaymentOp,
  createOfflineTelegramBackupOp,
  createOfflineWhatsappReminderOp,
  dedupeQueueByOpId,
  findForbiddenSnapshotKeys,
  reconcileSyncResults,
  resolveLocalId,
  type OfflineQueueItem,
  type OfflineSnapshot,
} from "../src/lib/offlineSyncPure";
import { buildOfflineContractPrintHtml, buildOfflineCsvExport } from "../src/lib/offlineExports";

function makeBaseSnapshot(): OfflineSnapshot {
  return {
    orgId: "org-1",
    orgName: "ГораСчёт Тест",
    canTakePayments: true,
    syncedAt: "2026-12-21T00:00:00.000Z",
    org: {
      id: "org-1",
      name: "ГораСчёт Тест",
      contractPrefix: "ГС-",
      defaultMarkupBp: 1500,
      roundTo: 100,
      city: "Грозный",
      phone: "+79990001122",
      legalName: "ИП Исмаилов",
    },
    clients: [
      { id: "cl-1", fullName: "Ахмад Алиев", phone: "+79991112233", note: "Постоянный", address: "г. Грозный" },
    ],
    contracts: [
      {
        id: "ct-1",
        number: 10,
        clientId: "cl-1",
        clientName: "Ахмад Алиев",
        clientPhone: "+79991112233",
        productName: "iPhone 16",
        status: "ACTIVE",
        totalAmount: 100_000_00,
        paidAmount: 20_000_00,
        remainingAmount: 80_000_00,
        monthlyPayment: 10_000_00,
        nextDueDate: "2026-12-10",
        nextDueAmount: 10_000_00,
        isOverdue: true,
        overdueAmount: 10_000_00,
        daysOverdue: 11,
        startDate: "2026-10-10",
        months: 8,
        downPayment: 20_000_00,
        price: 85_000_00,
        markup: 15_000_00,
        schedule: [
          { dueDate: "2026-11-10", amount: 10_000_00, paidAmount: 10_000_00 },
          { dueDate: "2026-12-10", amount: 10_000_00, paidAmount: 0 },
        ],
      },
    ],
    cashboxes: [{ id: "box-1", name: "Основная касса", balance: 50_000_00 }],
    cashboxTransactions: [],
    blacklist: [],
    recentPayments: [],
  };
}

describe("Full PWA offline queue, optimistic state & exports", () => {
  it("applies client_create, client_update, contract_create, payment, cashbox_tx, blacklist_add optimistically in FIFO order", () => {
    const base = makeBaseSnapshot();

    const opClient = createOfflineClientCreateOp({
      opId: "op-1",
      localId: "local-client-1",
      fullName: "Муса Хасанов",
      phone: "+79995556677",
      address: "ул. Мира, 5",
      createdAt: "2026-12-21T01:00:00.000Z",
    });

    const opClientEdit = createOfflineClientUpdateOp({
      opId: "op-2",
      clientId: "local-client-1",
      fullName: "Муса Хасанов-Обновлённый",
      note: "VIP",
      createdAt: "2026-12-21T01:01:00.000Z",
    });

    const opContract = createOfflineContractCreateOp({
      opId: "op-3",
      localId: "local-contract-1",
      clientId: "local-client-1",
      productName: "Ноутбук",
      price: 60_000_00,
      downPayment: 10_000_00,
      markupBp: 2000,
      months: 6,
      markupBase: "REMAINDER",
      startDate: "2026-12-21",
      cashboxId: "box-1",
      createdAt: "2026-12-21T01:02:00.000Z",
    });

    const opPay = createOfflinePaymentOp({
      opId: "op-4",
      contractId: "local-contract-1",
      cashboxId: "box-1",
      amount: 10_000_00,
      paidAt: "2026-12-21",
      createdAt: "2026-12-21T01:03:00.000Z",
    });

    const opCashOut = createOfflineCashboxTxOp({
      opId: "op-5",
      cashboxId: "box-1",
      direction: "OUT",
      amount: 5_000_00,
      date: "2026-12-21",
      note: "Аренда",
      createdAt: "2026-12-21T01:04:00.000Z",
    });

    const opBl = createOfflineBlacklistAddOp({
      opId: "op-6",
      fullName: "Нарушитель",
      phone: "+79990000000",
      reason: "Систематическая просрочка",
      createdAt: "2026-12-21T01:05:00.000Z",
    });

    const queue: OfflineQueueItem[] = [opBl, opPay, opContract, opClientEdit, opCashOut, opClient];
    const next = applyOfflineQueueToSnapshot(base, queue);

    // Base snapshot is not mutated
    expect(base.clients).toHaveLength(1);
    expect(base.contracts).toHaveLength(1);
    expect(base.cashboxes[0].balance).toBe(50_000_00);

    // Client created and updated
    const createdClient = next.clients.find((c) => c.id === "local-client-1");
    expect(createdClient?.fullName).toBe("Муса Хасанов-Обновлённый");
    expect(createdClient?.note).toBe("VIP");

    // Contract created with Murabaha math: remainder 50k * 20% = 10k markup -> total 70k, financed 60k, then paid 10k -> 50k remaining
    const createdContract = next.contracts.find((c) => c.id === "local-contract-1");
    expect(createdContract).toBeDefined();
    expect(createdContract?.clientName).toBe("Муса Хасанов-Обновлённый");
    expect(createdContract?.totalAmount).toBe(70_000_00);
    expect(createdContract?.remainingAmount).toBe(50_000_00);
    expect(createdContract?.schedule).toHaveLength(6);

    // Cashbox balance: 50k + 10k (downPayment) + 10k (payment) - 5k (expense) = 65k
    expect(next.cashboxes[0].balance).toBe(65_000_00);
    expect(next.cashboxTransactions).toHaveLength(1);
    expect(next.blacklist).toHaveLength(1);
    expect(next.recentPayments).toHaveLength(1);
  });

  it("resolves localClientId and localContractId inside a sync batch", () => {
    const clientMap = new Map<string, string>([["local-client-abc", "cl_real_42"]]);
    expect(resolveLocalId("local-client-abc", clientMap)).toBe("cl_real_42");
    expect(resolveLocalId("cl_existing", clientMap)).toBe("cl_existing");
  });

  it("dedupes queue by opId and reconciles applied/duplicate/error cleanly", () => {
    const wa = createOfflineWhatsappReminderOp({
      opId: "wa-1",
      clientPhone: "+79991112233",
      text: "Напоминание об оплате",
    });
    const tg = createOfflineTelegramBackupOp({ opId: "tg-1" });
    const deduped = dedupeQueueByOpId([wa, wa, tg]);
    expect(deduped).toHaveLength(2);

    const summary = reconcileSyncResults(deduped, [
      { opId: "wa-1", status: "duplicate" },
      { opId: "tg-1", status: "error", error: "Telegram не настроен" },
    ]);
    expect(summary.removedOpIds).toEqual(["wa-1"]);
    expect(summary.duplicateCount).toBe(1);
    expect(summary.errorCount).toBe(1);
    expect(summary.remainingQueue[0].status).toBe("error");
  });

  it("builds UTF-8 BOM CSV export with Russian headers and formula injection neutralization", () => {
    const snap = makeBaseSnapshot();
    snap.clients.push({ id: "cl-2", fullName: "=CMD|'/C calc'!A0", phone: "+79992223344" });
    const csv = buildOfflineCsvExport(snap);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("=== КАССЫ ===");
    expect(csv).toContain("=== ДОГОВОРЫ ===");
    expect(csv).toContain("=== КЛИЕНТЫ ===");
    expect(csv).toContain("ГС-10;Ахмад Алиев");
    // Formula cell neutralized with leading apostrophe
    expect(csv).toContain("'=CMD");
  });

  it("builds self-contained escaped printable Murabaha contract HTML", () => {
    const snap = makeBaseSnapshot();
    snap.contracts[0].productName = 'Смартфон <script>alert(1)</script>';
    const html = buildOfflineContractPrintHtml({
      org: snap.org,
      orgName: snap.orgName,
      contract: snap.contracts[0],
      client: snap.clients[0],
    });

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Договор рассрочки (мурабаха) №ГС-10");
    expect(html).toContain("window.print()");
    expect(html).toContain("График платежей");
    expect(html).not.toContain("<script>alert(1)</script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("detects forbidden secret/passport keys in snapshot sanitization check", () => {
    const clean = makeBaseSnapshot();
    expect(findForbiddenSnapshotKeys(clean)).toEqual([]);

    const dirty = {
      ...clean,
      clients: [{ ...clean.clients[0], passport: "4500 123456" }],
      passwordHash: "secret",
    };
    const hits = findForbiddenSnapshotKeys(dirty);
    expect(hits).toContain("clients[0].passport");
    expect(hits).toContain("passwordHash");
  });
});
