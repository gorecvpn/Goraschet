import { describe, it, expect } from "vitest";
import {
  formatRub,
  parseRub,
  calcContract,
  splitAmounts,
  generateSchedule,
  allocate,
  overdueInfo,
  earlyPayoff,
  realizedProfit,
} from "../src/lib/money";
import { contractState, profitFromPayments, forecast, type FullContract } from "../src/lib/stats";
import { allocateFunding, positionOf, summarizeInvestor, PPM, type ContractForInvest } from "../src/lib/investors";
import { computeSubscriptionStatus, suggestInvoiceAmountRub, BUILT_IN_PLAN_DEFAULTS } from "../src/lib/billingPure";
import { applyPromoCalculation } from "../src/lib/promosPure";
import { parseDate } from "../src/lib/dates";

function makeFullContract(overrides: Partial<FullContract> = {}): FullContract {
  const start = parseDate("2026-01-10");
  return {
    id: "c1",
    orgId: "org1",
    number: 1,
    clientId: "cl1",
    managerId: null,
    investorId: null,
    supplierId: null,
    stageId: null,
    tariffId: null,
    status: "ACTIVE",
    productName: "Смартфон",
    productDetails: null,
    items: [],
    purchasePrice: 8_000_000,
    price: 10_000_000,
    downPayment: 2_000_000,
    markupBp: 2500,
    markupPeriod: "TERM",
    markupBase: "REMAINDER",
    markup: 2_000_000,
    total: 12_000_000,
    payoffDiscount: 0,
    termMonths: 4,
    intervalDays: null,
    startDate: start,
    firstDueDate: parseDate("2026-02-10"),
    closedAt: null,
    notes: null,
    guarantors: [],
    createdAt: start,
    schedule: [
      { id: "s1", contractId: "c1", index: 1, dueDate: parseDate("2026-02-10"), amount: 2_500_000, paidAmount: 0, paidAt: null },
      { id: "s2", contractId: "c1", index: 2, dueDate: parseDate("2026-03-10"), amount: 2_500_000, paidAmount: 0, paidAt: null },
      { id: "s3", contractId: "c1", index: 3, dueDate: parseDate("2026-04-10"), amount: 2_500_000, paidAmount: 0, paidAt: null },
      { id: "s4", contractId: "c1", index: 4, dueDate: parseDate("2026-05-10"), amount: 2_500_000, paidAmount: 0, paidAt: null },
    ],
    payments: [],
    investor: null,
    fundings: [],
    ...overrides,
  };
}

describe("Финансовый аудит: форматирование и парсинг денег", () => {
  it("formatRub защищён от NaN, Infinity, null и дробных копеек", () => {
    expect(formatRub(NaN)).toBe("0\u00a0₽");
    expect(formatRub(Infinity)).toBe("0\u00a0₽");
    expect(formatRub(-Infinity)).toBe("0\u00a0₽");
    expect(formatRub(null)).toBe("0\u00a0₽");
    expect(formatRub(undefined)).toBe("0\u00a0₽");
    expect(formatRub(12345.6)).toBe("123,46\u00a0₽");
    expect(formatRub(-150000)).toBe("−1\u00a0500\u00a0₽");
    expect(formatRub(100050)).toBe("1\u00a0000,50\u00a0₽");
  });

  it("parseRub корректно парсит разные форматы и бросает ошибку на мусор", () => {
    expect(parseRub("12 345,50 ₽")).toBe(1234550);
    expect(parseRub("0")).toBe(0);
    expect(parseRub("")).toBe(0);
    expect(() => parseRub("12.345")).toThrow();
    expect(() => parseRub("abc")).toThrow();
  });
});

describe("Финансовый аудит: инварианты графика Мурабаха (без дрейфа копеек)", () => {
  it("sum(amounts) === financed === total - downPayment на 50+ комбинациях", () => {
    const prices = [100_000, 3_333_333, 9_999_999, 12_345_678, 50_000_000];
    const terms = [1, 3, 6, 7, 11, 12, 24];
    const roundSteps = [1, 100, 1000, 10000];
    for (const price of prices) {
      for (const termMonths of terms) {
        for (const roundTo of roundSteps) {
          const downPayment = Math.floor(price * 0.15);
          for (const mode of ["LAST", "EQUAL"] as const) {
            const calc = calcContract({
              price,
              downPayment,
              termMonths,
              markupBp: 350,
              period: "MONTH",
              base: "REMAINDER",
              roundTo,
              mode,
            });
            expect(calc.total).toBe(price + calc.markup);
            expect(calc.financed).toBe(calc.total - downPayment);
            expect(calc.amounts.length).toBe(termMonths);
            expect(calc.amounts.reduce((a, b) => a + b, 0)).toBe(calc.financed);
            for (const a of calc.amounts) {
              expect(Number.isInteger(a)).toBe(true);
              expect(a).toBeGreaterThanOrEqual(0);
            }
          }
        }
      }
    }
  });

  it("100% первый взнос и 0% наценка дают пустой график и 0 financed", () => {
    const calc = calcContract({ price: 5_000_000, downPayment: 5_000_000, termMonths: 6, markupBp: 0 });
    expect(calc.financed).toBe(0);
    expect(calc.amounts).toEqual([]);
    expect(generateSchedule(calc.financed, 6, parseDate("2026-02-01"))).toEqual([]);
  });

  it("splitAmounts сохраняет точную сумму даже на малых копейках", () => {
    expect(splitAmounts(100, 3, 100)).toEqual([33, 33, 34]);
    expect(splitAmounts(2, 3, 100)).toEqual([0, 0, 2]);
    expect(splitAmounts(10_000, 3, 5000)).toEqual([3333, 3333, 3334]);
  });
});

describe("Финансовый аудит: распределение оплат и просрочка (0% пеней)", () => {
  it("sum(paid) + overpaid === sum(credits) для частичных, переплетённых и избыточных оплат", () => {
    const items = [{ amount: 300_000 }, { amount: 300_000 }, { amount: 400_000 }];
    const credits = [
      { amount: 250_000, date: parseDate("2026-03-05") },
      { amount: 100_000, date: parseDate("2026-02-10") }, // более ранняя дата должна примениться первой
      { amount: 800_000, date: parseDate("2026-04-01") },
    ];
    const res = allocate(items, credits);
    const totalPaid = res.paid.reduce((a, b) => a + b, 0);
    const totalCredits = credits.reduce((a, b) => a + b.amount, 0);
    expect(totalPaid + res.overpaid).toBe(totalCredits);
    expect(res.paid).toEqual([300_000, 300_000, 400_000]);
    expect(res.overpaid).toBe(150_000);
    // Первый пункт закрылся 5 марта (100k от 10 фев + 200k от 5 мар)
    expect(res.paidAt[0]?.toISOString().slice(0, 10)).toBe("2026-03-05");
  });

  it("contractState ВСЕГДА обнуляет просрочку и остаток для CANCELLED и CLOSED договоров", () => {
    const today = parseDate("2026-06-01");
    const cancelled = makeFullContract({ status: "CANCELLED" });
    const closed = makeFullContract({ status: "CLOSED" });
    const active = makeFullContract({ status: "ACTIVE" });

    const sCancelled = contractState(cancelled, today);
    expect(sCancelled.overdueAmount).toBe(0);
    expect(sCancelled.overdueDays).toBe(0);
    expect(sCancelled.overdueCount).toBe(0);
    expect(sCancelled.remaining).toBe(0);
    expect(sCancelled.nextDue).toBeNull();

    const sClosed = contractState(closed, today);
    expect(sClosed.overdueAmount).toBe(0);
    expect(sClosed.remaining).toBe(0);
    expect(sClosed.nextDue).toBeNull();

    const sActive = contractState(active, today);
    expect(sActive.overdueAmount).toBe(10_000_000);
    expect(sActive.overdueCount).toBe(4);
    expect(sActive.remaining).toBe(10_000_000);
  });

  it("overdueInfo не начисляет штрафы/пени и точно считает дни", () => {
    const info = overdueInfo(
      [
        { dueDate: parseDate("2026-03-01"), amount: 500_000, paidAmount: 200_000 },
        { dueDate: parseDate("2026-04-01"), amount: 500_000, paidAmount: 0 },
      ],
      parseDate("2026-03-11"),
    );
    expect(info.overdueAmount).toBe(300_000);
    expect(info.overdueDays).toBe(10);
    expect(info.overdueCount).toBe(1);
    expect(info.remaining).toBe(800_000);
    expect(info.nextDue?.amount).toBe(500_000);
  });

  it("profitFromPayments и forecast игнорируют отменённые договоры", () => {
    const cancelled = makeFullContract({
      status: "CANCELLED",
      payments: [
        {
          id: "p1",
          orgId: "org1",
          contractId: "c1",
          cashboxId: null,
          userId: null,
          kind: "REGULAR",
          amount: 2_500_000,
          date: parseDate("2026-02-10"),
          note: null,
          createdAt: parseDate("2026-02-10"),
        },
      ],
    });
    const prof = profitFromPayments([cancelled], parseDate("2026-01-01"), parseDate("2026-12-31"));
    expect(prof.collected).toBe(0);
    expect(prof.margin).toBe(0);
    const fc = forecast([cancelled], parseDate("2026-02-01"), 3);
    expect(fc.every((m) => m.expected === 0)).toBe(true);
  });
});

describe("Финансовый аудит: досрочное погашение (ибра) и реализованная прибыль", () => {
  it("earlyPayoff допускает скидку вплоть до полного прощения, но не больше остатка", () => {
    expect(earlyPayoff(1_000_000, 200_000)).toEqual({ toPay: 800_000, discount: 200_000 });
    expect(earlyPayoff(1_000_000, 1_000_000)).toEqual({ toPay: 0, discount: 1_000_000 });
    expect(() => earlyPayoff(1_000_000, 1_000_001)).toThrow();
    expect(() => earlyPayoff(1_000_000, -1)).toThrow();
  });

  it("realizedProfit не превышает полную маржу при переплате и возвращает 0 при <= 0", () => {
    const c = { total: 12_000_000, markup: 2_000_000, purchasePrice: 8_000_000, payoffDiscount: 0 };
    expect(realizedProfit(c, 0)).toBe(0);
    expect(realizedProfit(c, -100)).toBe(0);
    expect(realizedProfit(c, 12_000_000)).toBe(4_000_000);
    // Даже если передано больше effTotal, прибыль ограничена маржой
    expect(realizedProfit(c, 15_000_000)).toBe(4_000_000);
    // Скидка уменьшает и эффективную сумму, и маржу
    expect(realizedProfit({ ...c, payoffDiscount: 1_000_000 }, 11_000_000)).toBe(3_000_000);
  });
});

describe("Финансовый аудит: инвесторы (мудараба, сумма долей <= 100%)", () => {
  it("allocateFunding никогда не превышает 100% (PPM) даже при 3 и 7 инвесторах", () => {
    const cases = [
      { need: 1_000_000, avail: [1_000_000, 1_000_000, 1_000_000] },
      { need: 1_000_003, avail: [333_335, 333_335, 333_335] },
      { need: 7_777_777, avail: [2_000_000, 2_000_000, 2_000_000, 2_000_000, 2_000_000, 2_000_000, 2_000_000] },
      { need: 5_000_000, avail: [1_000_000, 1_000_000, 1_000_000] }, // частичное покрытие (60%)
    ];
    for (const tc of cases) {
      const pool = tc.avail.map((available, idx) => ({
        investorId: "inv" + idx,
        available,
        profitShareBp: 6000,
      }));
      const alloc = allocateFunding(tc.need, pool);
      const totalAmt = alloc.reduce((s, a) => s + a.amount, 0);
      const totalPpm = alloc.reduce((s, a) => s + a.sharePpm, 0);
      const expectedAmt = Math.min(tc.need, tc.avail.reduce((a, b) => a + b, 0));
      expect(totalAmt).toBe(expectedAmt);
      expect(totalPpm).toBeLessThanOrEqual(PPM);
      if (expectedAmt === tc.need) {
        expect(totalPpm).toBe(PPM);
      }
    }
  });

  it("отменённый договор возвращает капитал инвестора и даёт 0 прибыли", () => {
    const c: ContractForInvest = {
      id: "c-cancel",
      status: "CANCELLED",
      total: 12_000_000,
      markup: 2_000_000,
      price: 10_000_000,
      downPayment: 0,
      purchasePrice: 8_000_000,
      payoffDiscount: 0,
      investorId: null,
      payments: [{ amount: 3_000_000 }],
      fundings: [{ investorId: "inv1", amount: 8_000_000, sharePpm: PPM, profitShareBp: 7000 }],
    };
    const pos = positionOf(c, c.fundings![0]);
    expect(pos.profit).toBe(0);
    expect(pos.inDeal).toBe(0);
    expect(pos.returned).toBe(8_000_000);

    const sum = summarizeInvestor({ id: "inv1", profitShareBp: 7000 }, [c], [
      { type: "INVESTOR_IN", amount: 8_000_000, investorId: "inv1" },
    ]);
    expect(sum.accrued).toBe(0);
    expect(sum.inDeals).toBe(0);
    expect(sum.free).toBe(8_000_000);
  });
});

describe("Финансовый аудит: биллинг, подписки и промокоды", () => {
  it("computeSubscriptionStatus точно отрабатывает граничные дни (0, 7, 8, истёк, блок, % с продаж)", () => {
    const now = new Date("2026-06-10T12:00:00Z");
    const inDays = (d: number) => new Date(now.getTime() + d * 86_400_000);

    expect(computeSubscriptionStatus({ subscriptionStatus: "ACTIVE", trialEndsAt: now, paidUntil: inDays(8) }, now).state).toBe("active");
    expect(computeSubscriptionStatus({ subscriptionStatus: "ACTIVE", trialEndsAt: now, paidUntil: inDays(7) }, now).state).toBe("expiring_soon");
    expect(computeSubscriptionStatus({ subscriptionStatus: "ACTIVE", trialEndsAt: now, paidUntil: inDays(-1) }, now).state).toBe("expired");
    expect(computeSubscriptionStatus({ subscriptionStatus: "BLOCKED", trialEndsAt: inDays(30), paidUntil: inDays(30) }, now).state).toBe("expired");
    expect(computeSubscriptionStatus({ subscriptionStatus: "ACTIVE", trialEndsAt: now, paidUntil: null, billingModel: "SALES_PERCENT" }, now).state).toBe("free");
  });

  it("suggestInvoiceAmountRub и applyPromoCalculation никогда не дают отрицательных сумм", () => {
    const biz = BUILT_IN_PLAN_DEFAULTS.find((p) => p.code === "business")!;
    expect(suggestInvoiceAmountRub(biz, 1)).toBe(9990);
    expect(suggestInvoiceAmountRub(biz, 12)).toBe(99900);

    expect(applyPromoCalculation({ type: "DISCOUNT_PERCENT", value: 150 }, 9990).finalAmountRub).toBe(0);
    expect(applyPromoCalculation({ type: "DISCOUNT_RUB", value: 50000 }, 9990).finalAmountRub).toBe(0);
    expect(applyPromoCalculation({ type: "DISCOUNT_PERCENT", value: 20 }, 10000)).toEqual({
      finalAmountRub: 8000,
      discountRub: 2000,
      bonusDays: 0,
    });
  });
});
