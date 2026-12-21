import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";
import {
  formatReceiptPaymentDateTime,
  generatePaymentReceiptPdf,
  receiptPdfFileName,
} from "../src/lib/receiptPdf";

const root = path.join(__dirname, "..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

describe("О приложении: единый экран онлайн и офлайн", () => {
  it("AboutView не содержит слова PWA", () => {
    expect(read("src/components/views/AboutView.tsx")).not.toContain("PWA");
  });

  it("онлайн /about и офлайн-вкладка используют общий AboutView", () => {
    expect(read("src/app/(app)/about/page.tsx")).toContain("@/components/views/AboutView");
    const offline = read("src/components/offline/OfflineOperationsTabs.tsx");
    expect(offline).toContain("@/components/views/AboutView");
    expect(offline).not.toContain("ГораСчёт PWA");
    const view = read("src/components/views/AboutView.tsx");
    expect(view).toContain("Офлайн-режим");
    expect(view).toContain("AppLink");
    expect(view).toContain("/settings?tab=security");
  });
});

describe("PDF-квитанция об оплате", () => {
  it("генерирует валидный PDF с кириллицей", async () => {
    const bytes = await generatePaymentReceiptPdf({
      receiptNumber: "A1B2C3D4",
      orgName: "ГораСчёт Грозный",
      orgPhone: "79281234567",
      amount: 2500050,
      contractNumberLabel: "Д-15",
      contractStartDateLabel: "01.10.2026",
      clientName: "Ахмадов Руслан Саидович",
      clientPhone: "79287654321",
      productName: "Смартфон 256 ГБ",
      paymentKindLabel: "Платёж",
      paymentDate: new Date("2026-12-20T00:00:00Z"),
      createdAt: new Date("2026-12-20T11:30:00Z"),
      cashboxName: "Основная касса",
      receiverName: "Исмаилов И.И.",
      remainingAmount: 7500000,
      note: "Оплата наличными",
    });
    expect(bytes.length).toBeGreaterThan(1000);
    expect(Buffer.from(bytes.slice(0, 5)).toString("latin1")).toBe("%PDF-");
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(1);
  });

  it("показывает время оплаты по Москве и имя файла", () => {
    expect(
      formatReceiptPaymentDateTime(new Date("2026-12-20T00:00:00Z"), new Date("2026-12-20T11:30:00Z"))
    ).toBe("20.12.2026 14:30");
    expect(receiptPdfFileName("cmabc123xyz9876")).toBe("kvitanciya-3xyz9876.pdf");
  });

  it("квитанция содержит кнопку отправки PDF в WhatsApp и офлайн-подсказку", () => {
    const v = read("src/components/views/PaymentReceiptView.tsx");
    expect(v).toContain("Отправить PDF в WhatsApp");
    expect(v).toContain("Для отправки PDF в WhatsApp нужен интернет");
  });
});
