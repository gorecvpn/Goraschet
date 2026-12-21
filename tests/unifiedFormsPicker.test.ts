import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { filterClientsForPicker } from "../src/lib/clientPickerSearch";
import {
  buildContractClientsFromSnapshot,
  buildContractTariffsFromSnapshot,
  buildManagerOptionsFromSnapshot,
  offlineClientInputFromForm,
  offlineContractInputFromForm,
} from "../src/lib/offlineViewAdapters";
import { createOfflineClientCreateOp, createOfflineContractCreateOp, type OfflineSnapshot } from "../src/lib/offlineSyncPure";

const src = (p: string) => readFileSync(join(__dirname, "..", p), "utf8");

const clients = [
  { id: "1", name: "Ибрагимов Ислам", phone: "79280001122" },
  { id: "2", name: "Петрова Анна", phone: "79031112233" },
  { id: "3", name: "Ёлкин Пётр", phone: "+7 (928) 555-44-33" },
];

describe("client picker search", () => {
  it("filters by name case-insensitively (Cyrillic)", () => {
    expect(filterClientsForPicker(clients, "ибрагим").map((c) => c.id)).toEqual(["1"]);
    expect(filterClientsForPicker(clients, "ПЕТРОВА").map((c) => c.id)).toEqual(["2"]);
    expect(filterClientsForPicker(clients, "петр").map((c) => c.id)).toEqual(["2", "3"]);
    expect(filterClientsForPicker(clients, "  ").length).toBe(3);
    expect(filterClientsForPicker(clients, "сидоров").length).toBe(0);
  });
  it("filters by phone digits in any format", () => {
    expect(filterClientsForPicker(clients, "555-44").map((c) => c.id)).toEqual(["3"]);
    expect(filterClientsForPicker(clients, "8 928 000").map((c) => c.id)).toEqual(["1"]);
    expect(filterClientsForPicker(clients, "+7 (903)").map((c) => c.id)).toEqual(["2"]);
    expect(filterClientsForPicker(clients, "1112233").map((c) => c.id)).toEqual(["2"]);
  });
});

describe("shared ClientForm / ContractForm online and offline", () => {
  it("ContractForm uses the searchable in-block picker, no visible native select for clients", () => {
    const cf = src("src/components/ContractForm.tsx");
    expect(cf).toContain("<ClientPicker");
    expect(cf).not.toContain("<option value=\"\" disabled>Выберите клиента");
    expect(cf).not.toMatch(/<select name="clientId"/);
    const picker = src("src/components/ClientPicker.tsx");
    expect(picker).toContain("Поиск клиента по ФИО или телефону…");
    expect(picker).toContain("max-h-64 overflow-y-auto");
    expect(picker).toContain("Изменить");
    expect(picker).not.toMatch(/<select/);
  });
  it("online and offline entry points render the same ClientForm and ContractForm", () => {
    expect(src("src/app/(app)/clients/new/page.tsx")).toContain('from "@/components/ClientForm"');
    expect(src("src/app/(app)/contracts/new/page.tsx")).toContain('from "@/components/ContractForm"');
    const oc = src("src/components/offline/OfflineClientsTab.tsx");
    expect(oc).toContain('from "@/components/ClientForm"');
    expect(oc).toContain("<ClientForm");
    expect(oc).not.toContain("Создать клиента");
    const ok = src("src/components/offline/OfflineContractsTab.tsx");
    expect(ok).toContain('from "@/components/ContractForm"');
    expect(ok).toContain('from "@/components/ClientForm"');
    expect(ok).toContain("+ Новый клиент");
    expect(ok).not.toContain("Новый договор мурабахи");
  });
  it("passport scan offline shows the internet hint", () => {
    expect(src("src/components/PassportScanButton.tsx")).toContain("Распознавание паспорта доступно при подключении к интернету");
  });
  it("bumps service worker cache to v17", () => {
    expect(src("public/sw.js")).toContain('const CACHE = "goraschet-pwa-v17"');
  });
});

function fd(entries: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(entries)) f.set(k, v);
  return f;
}

const snapshot = {
  orgId: "o",
  orgName: "Org",
  canTakePayments: true,
  syncedAt: "",
  org: { id: "o", name: "Org", contractPrefix: "№", defaultMarkupBp: 1500, roundTo: 100, city: null, phone: null, legalName: null },
  permissions: { canManageContracts: true, canSeeFinance: true, isOwner: true, blacklistEnabled: false, whatsappConfigured: false, telegramBackupEnabled: false },
  clients: [{ id: "c1", fullName: "Петрова Анна", phone: "79031112233" }, { id: "c2", fullName: "Ибрагимов Ислам", phone: "79280001122" }],
  contracts: [],
  cashboxes: [{ id: "b1", name: "Касса", balance: 0 }],
  staff: [{ id: "m1", name: "Менеджер", email: "", phone: null, role: "MANAGER", seeAllClients: true, canDelete: false, monthlySalary: 0, active: true, createdAt: "" }],
  tariffs: [{ id: "t1", name: "6 мес", minMonths: 1, maxMonths: 6, markupBp: 1000, period: "TERM", base: "REMAINDER", minDownBp: 0, isDefault: true, allowOverride: true }],
} as unknown as OfflineSnapshot;

describe("offline form adapters", () => {
  it("maps shared ClientForm fields to client_create op", () => {
    const input = offlineClientInputFromForm(fd({ fullName: " Тестов Тест ", phone: "+7 928 111-22-33", notes: "заметка", passport: "1234 567890", managerId: "m1" }));
    const op = createOfflineClientCreateOp(input);
    expect(op.type).toBe("client_create");
    expect(op.payload.fullName).toBe("Тестов Тест");
    expect(op.payload.note).toBe("заметка");
    expect(op.payload.passport).toBe("1234 567890");
    expect(op.payload.managerId).toBe("m1");
  });
  it("maps shared ContractForm fields to contract_create op", () => {
    const input = offlineContractInputFromForm(
      fd({ clientId: "c1", productName: "iPhone", price: "100000", downPayment: "10000", termMonths: "6", markupPercent: "15", base: "PRICE", roundTo: "1000", mode: "EQUAL", cashboxId: "b1", startDate: "2026-12-21", firstDueDate: "2027-01-21", notes: "n", markupManual: "5000" }),
      snapshot,
    );
    const op = createOfflineContractCreateOp(input);
    expect(op.payload.clientId).toBe("c1");
    expect(op.payload.price).toBe(10000000);
    expect(op.payload.downPayment).toBe(1000000);
    expect(op.payload.markupBp).toBe(1500);
    expect(op.payload.markupBase).toBe("PRICE");
    expect(op.payload.markupOverride).toBe(500000);
    expect(op.payload.roundTo).toBe(1000);
    expect(op.payload.scheduleMode).toBe("EQUAL");
    expect(op.payload.cashboxId).toBe("b1");
    expect(op.payload.note).toBe("n");
  });
  it("builds picker options, tariffs and managers from snapshot", () => {
    expect(buildContractClientsFromSnapshot(snapshot).map((c) => c.name)).toEqual(["Ибрагимов Ислам", "Петрова Анна"]);
    expect(buildContractTariffsFromSnapshot(snapshot)[0]).toMatchObject({ id: "t1", active: true });
    expect(buildManagerOptionsFromSnapshot(snapshot)).toEqual([{ id: "m1", name: "Менеджер" }]);
  });
});

describe("bottom nav calculator", () => {
  it("replaces Должники with Калькулятор in online and offline bottom nav", () => {
    const on = readFileSync("src/app/(app)/layout.tsx", "utf8");
    const off = readFileSync("src/app/offline/page.tsx", "utf8");
    expect(on).toContain('<NavLink href="/calculator" className={tab}>');
    expect(on).not.toContain('<NavLink href="/debtors" className={tab}>');
    expect(off).toContain('aria-current={tab === "calculator" ? "page" : undefined}');
    expect(off).not.toContain('aria-current={tab === "debtors" ? "page" : undefined}');
  });
});
