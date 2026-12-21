import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import {
  composeStructuredAddress,
  computeContractItemsSummary,
  computeContractMissingFields,
  computeDownPaymentFromPercent,
  computeManualTotalMarkupOverride,
  extractRuPhoneDigits10,
  formatPassportNumber,
  formatPassportSeries,
  formatPhoneMaskRu,
  isFormDirty,
  joinPassportSeriesNumber,
  splitPassportSeriesNumber,
  toFullRuPhone,
} from "../src/lib/formHelpers";
import { normalizePhone } from "../src/lib/normalize";

const ROOT = path.resolve(__dirname, "..");
const readSrc = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

describe("Bottom nav rename Оплаты -> Платежи (online + offline)", () => {
  it("shows Платежи and Калькулятор in online mobile bottom nav", () => {
    const layout = readSrc("src/app/(app)/layout.tsx");
    const navMatch = layout.match(/<nav[\s\S]*?<\/nav>/);
    expect(navMatch).toBeTruthy();
    const nav = navMatch![0];
    expect(nav).toContain("Главная");
    expect(nav).toContain("Клиенты");
    expect(nav).toContain("Платежи");
    expect(nav).not.toContain("Оплаты");
    expect(nav).toContain("Договоры");
    expect(nav).toContain("Калькулятор");
  });

  it("shows Платежи and Калькулятор in offline mobile bottom nav", () => {
    const offline = readSrc("src/app/offline/page.tsx");
    const navIdx = offline.lastIndexOf("<nav");
    expect(navIdx).toBeGreaterThan(-1);
    const nav = offline.slice(navIdx);
    expect(nav).toContain("Главная");
    expect(nav).toContain("Клиенты");
    expect(nav).toContain("Платежи");
    expect(nav).not.toContain("Оплаты");
    expect(nav).toContain("Договоры");
    expect(nav).toContain("Калькулятор");
  });
});

describe("Phone mask, passport split/join, address composition & dirty state", () => {
  it("formats and normalizes Russian phone numbers cleanly", () => {
    expect(extractRuPhoneDigits10("+7 (999) 123-45-67")).toBe("9991234567");
    expect(extractRuPhoneDigits10("89991234567")).toBe("9991234567");
    expect(formatPhoneMaskRu("9991234567")).toBe("(999) 123-45-67");
    expect(toFullRuPhone("9991234567")).toBe("+7 (999) 123-45-67");
    expect(normalizePhone(toFullRuPhone("9991234567"))).toBe("79991234567");
    expect(toFullRuPhone("")).toBe("");
  });

  it("splits and joins passport series and number", () => {
    expect(formatPassportSeries("1234")).toBe("12 34");
    expect(formatPassportNumber("567890123")).toBe("567890");
    expect(splitPassportSeriesNumber("1234 567890")).toEqual({
      series: "12 34",
      number: "567890",
    });
    expect(joinPassportSeriesNumber("12 34", "567890")).toBe("1234 567890");
    expect(joinPassportSeriesNumber("", "")).toBe("");
  });

  it("composes structured address fields cleanly", () => {
    expect(
      composeStructuredAddress({
        region: "Чеченская Республика, г. Грозный",
        street: "ул. Центральная",
        house: "12",
        flat: "5",
      }),
    ).toBe("Чеченская Республика, г. Грозный, ул. Центральная, д. 12, кв. 5");
    expect(
      composeStructuredAddress({
        region: "Грозный",
        house: "д. 7",
      }),
    ).toBe("Грозный, д. 7");
  });

  it("detects unsaved-changes dirty state", () => {
    expect(isFormDirty('{"a":"1"}', '{"a":"1"}')).toBe(false);
    expect(isFormDirty('{"a":"1"}', '{"a":"2"}')).toBe(true);
  });
});

describe("Multi-item ContractForm math & missing-fields checklist", () => {
  it("sums multi-item positions and builds combined product name", () => {
    const summary = computeContractItemsSummary([
      { id: "1", name: "iPhone 15 Pro", quantity: 2, price: "80000", purchasePrice: "70000" },
      { id: "2", name: "AirPods Pro", quantity: 1, price: "20000", purchasePrice: "15000" },
    ]);
    expect(summary.totalPriceK).toBe(18000000);
    expect(summary.totalPurchaseK).toBe(15500000);
    expect(summary.combinedProductName).toBe("iPhone 15 Pro ×2, AirPods Pro");
    expect(summary.hasItemName).toBe(true);
    expect(summary.serializedItems).toEqual([
      { name: "iPhone 15 Pro", quantity: 2, price: 8000000 },
      { name: "AirPods Pro", quantity: 1, price: 2000000 },
    ]);
  });

  it("computes down payment from percent and manual total markup override", () => {
    expect(computeDownPaymentFromPercent(10000000, 20)).toBe(2000000);
    expect(computeDownPaymentFromPercent(10000000, 0)).toBe(0);
    expect(computeManualTotalMarkupOverride({ manualTotalK: 12500000, priceK: 10000000 })).toBe(2500000);
    expect(computeManualTotalMarkupOverride({ manualTotalK: 9000000, priceK: 10000000 })).toBeNull();
  });

  it("builds dynamic missing-fields checklist", () => {
    expect(
      computeContractMissingFields({
        clientId: "",
        hasItemName: false,
        totalPriceK: 0,
        termMonths: 12,
      }),
    ).toEqual(["клиент", "название товара", "цена товара"]);

    expect(
      computeContractMissingFields({
        clientId: "c1",
        hasItemName: true,
        totalPriceK: 5000000,
        termMonths: 12,
      }),
    ).toEqual([]);
  });

  it("wires UnsavedChangesModal, address autocomplete, and keeps passport out of offline snapshot", () => {
    const clientForm = readSrc("src/components/ClientForm.tsx");
    const contractForm = readSrc("src/components/ContractForm.tsx");
    const snapshot = readSrc("src/app/api/offline/snapshot/route.ts");
    expect(clientForm).toContain("UnsavedChangesModal");
    expect(clientForm).toContain("/api/address/suggest");
    expect(contractForm).toContain("UnsavedChangesModal");
    expect(contractForm).toContain("Итоговая цена вручную");
    expect(snapshot).not.toContain("passport:");
    expect(snapshot).not.toContain("passportIssued");
  });
});
