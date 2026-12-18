import { describe, it, expect } from "vitest";
import { availableToWithdrawBreakdown, forecast } from "../src/lib/stats";
import { debtorStatus, riskScore } from "../src/lib/debtors";
import { parseDate } from "../src/lib/dates";

const d = parseDate;

describe("Свободный капитал (availableToWithdrawBreakdown)", () => {
  it("считает свободный остаток и строку разбивки при положительном балансе", () => {
    const res = availableToWithdrawBreakdown({
      cashboxesTotal: 500_000_00,
      supplierDebt: 120_000_00,
      investorPayoutsDue: 80_000_00,
    });
    expect(res.freeCash).toBe(300_000_00);
    expect(res.availableToWithdraw).toBe(300_000_00);
    expect(res.shortfallReason).toBeNull();
    expect(res.summaryLine).toContain("В кассах");
    expect(res.summaryLine).toContain("поставщикам");
    expect(res.summaryLine).toContain("инвесторам");
  });

  it("обнуляет availableToWithdraw и объясняет причину при дефиците под поставщиков и инвесторов", () => {
    const both = availableToWithdrawBreakdown({
      cashboxesTotal: 100_000_00,
      supplierDebt: 70_000_00,
      investorPayoutsDue: 50_000_00,
    });
    expect(both.freeCash).toBe(-20_000_00);
    expect(both.availableToWithdraw).toBe(0);
    expect(both.shortfallReason).toContain("поставщикам");
    expect(both.shortfallReason).toContain("инвесторам");

    const supOnly = availableToWithdrawBreakdown({
      cashboxesTotal: 100_000_00,
      supplierDebt: 120_000_00,
      investorPayoutsDue: 0,
    });
    expect(supOnly.availableToWithdraw).toBe(0);
    expect(supOnly.shortfallReason).toBe("Деньги зарезервированы под долг поставщикам");

    const invOnly = availableToWithdrawBreakdown({
      cashboxesTotal: 100_000_00,
      supplierDebt: 0,
      investorPayoutsDue: 100_000_00,
    });
    expect(invOnly.availableToWithdraw).toBe(0);
    expect(invOnly.shortfallReason).toBe("Деньги зарезервированы под выплаты инвесторам");

    const empty = availableToWithdrawBreakdown({
      cashboxesTotal: 0,
      supplierDebt: 0,
      investorPayoutsDue: 0,
    });
    expect(empty.availableToWithdraw).toBe(0);
    expect(empty.shortfallReason).toBe("В кассах пока нет свободных средств");
  });
});

describe("Прогноз поступлений на 6 месяцев (forecast)", () => {
  it("группирует неоплаченные платежи активных договоров по 6 месяцам и включает прошлую просрочку в текущий", () => {
    const today = d("2026-12-19");
    const mkItem = (due: string, amount: number, paidAmount = 0) => ({
      id: due,
      contractId: "c1",
      index: 1,
      dueDate: d(due),
      amount,
      paidAmount,
      paidAt: null,
    });
    const res = forecast(
      [
        {
          status: "ACTIVE",
          schedule: [
            mkItem("2026-11-10", 10000, 2000), // просрочено 8000 -> в 2026-12
            mkItem("2026-12-25", 10000, 0),    // 2026-12: +10000 = 18000
            mkItem("2027-01-25", 10000, 3000), // 2027-01: 7000
            mkItem("2027-03-25", 15000, 0),    // 2027-03: 15000
          ],
        },
        {
          status: "CANCELLED",
          schedule: [mkItem("2026-12-20", 99999, 0)],
        },
      ],
      today,
      6
    );
    expect(res).toHaveLength(6);
    expect(res[0]).toEqual({ key: "2026-12", expected: 18000 });
    expect(res[1]).toEqual({ key: "2027-01", expected: 7000 });
    expect(res[2]).toEqual({ key: "2027-02", expected: 0 });
    expect(res[3]).toEqual({ key: "2027-03", expected: 15000 });
    expect(res[4]).toEqual({ key: "2027-04", expected: 0 });
    expect(res[5]).toEqual({ key: "2027-05", expected: 0 });
  });
});

describe("Приоритет должников и CRM-статусы", () => {
  it("ранжирует должников по риску (сумма × дни) по убыванию", () => {
    const list = [
      { id: "low", risk: riskScore(500_000, 3) },
      { id: "high", risk: riskScore(1_000_000, 20) },
      { id: "mid", risk: riskScore(800_000, 10) },
    ].sort((a, b) => b.risk - a.risk);
    expect(list.map((x) => x.id)).toEqual(["high", "mid", "low"]);
  });

  it("отмечает срок обещания сегодня как Связаться сегодня", () => {
    const today = d("2026-12-19");
    const st = debtorStatus({
      overdueAmount: 500_000,
      contacts: [{ type: "PROMISE", createdAt: new Date("2026-12-15T10:00:00Z"), promiseDate: today, promiseAmount: 500_000 }],
      payments: [],
      today,
    });
    expect(st.promised).toBe(true);
    expect(st.contactToday).toBe(true);
    expect(st.reason).toBe("сегодня срок обещания");
  });
});
