import { describe, it, expect } from "vitest";
import { generateClientReconciliationPdf, generateInvestorMonthlyReportPdf } from "../src/lib/reportPdfs";

describe("reportPdfs", () => {
  it("генерирует валидный PDF акта сверки для клиента с кириллицей", async () => {
    const bytes = await generateClientReconciliationPdf({
      orgName: "ГораСчёт Грозный",
      orgSigner: "Исмаилов И.И.",
      clientFullName: "Ахмадов Руслан Саидович",
      clientPhone: "79281234567",
      clientPassport: "9615 112233",
      generatedAt: new Date("2026-12-20T00:00:00Z"),
      totalCharged: 12000000,
      totalPaid: 4500000,
      totalRemaining: 7500000,
      contracts: [
        {
          contractNumber: "Д-1",
          startDate: new Date("2026-10-01T00:00:00Z"),
          productName: "Смартфон 256 ГБ",
          total: 12000000,
          paid: 4500000,
          remaining: 7500000,
          statusLabel: "Действует",
        },
      ],
      payments: [
        {
          date: new Date("2026-10-01T00:00:00Z"),
          contractNumber: "Д-1",
          kindLabel: "Первый взнос",
          amount: 2000000,
          note: "Наличные",
        },
        {
          date: new Date("2026-11-01T00:00:00Z"),
          contractNumber: "Д-1",
          kindLabel: "Платёж",
          amount: 2500000,
          note: null,
        },
      ],
    });

    expect(bytes.length).toBeGreaterThan(5000);
    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");
  });

  it("генерирует валидный PDF ежемесячного отчёта инвестору (Мурабаха)", async () => {
    const bytes = await generateInvestorMonthlyReportPdf({
      orgName: "ГораСчёт Грозный",
      orgSigner: "Исмаилов И.И.",
      investorName: "Хасанов Магомед",
      investorPhone: "79287778899",
      profitShareBp: 7000,
      periodLabel: "Декабрь 2026",
      generatedAt: new Date("2026-12-20T00:00:00Z"),
      investedTotal: 50000000,
      returnedCapital: 15000000,
      inDeals: 35000000,
      accruedProfitTotal: 8400000,
      accruedProfitPeriod: 2100000,
      paidOutTotal: 4000000,
      paidOutPeriod: 2000000,
      payable: 4400000,
      contracts: [
        {
          contractNumber: "Д-12",
          clientName: "Исмаилов Мухаммад",
          productName: "Ноутбук Pro",
          capital: 10000000,
          returned: 4000000,
          inDeal: 6000000,
          profit: 1400000,
          statusLabel: "Действует",
        },
      ],
      periodTxs: [
        {
          date: new Date("2026-12-10T00:00:00Z"),
          typeLabel: "Выплата",
          cashboxName: "Основная касса",
          amount: 2000000,
          note: "Выплата доли прибыли",
        },
      ],
    });

    expect(bytes.length).toBeGreaterThan(5000);
    const header = Buffer.from(bytes.slice(0, 5)).toString("ascii");
    expect(header).toBe("%PDF-");
  });
});
