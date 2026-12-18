import { describe, it, expect } from "vitest";
import { allocateFunding, summarizeInvestor, positionOf, fundingNeed, repaidFraction, capitalShares, PPM, type ContractForInvest } from "../src/lib/investors";
import { calcContract, generateSchedule, termInMonths, validateInterval, realizedProfit, shareOf } from "../src/lib/money";
import { debtorStatus, riskScore } from "../src/lib/debtors";
import { agingBuckets, clientReliability, newVsRepeat, salesByMonth, supplierDebt } from "../src/lib/reports";
import { onboardingSteps } from "../src/lib/onboarding";
import { parseDate, toISODate } from "../src/lib/dates";

const d = parseDate;
const contract = (o: Partial<ContractForInvest> = {}): ContractForInvest => ({
  id: "c1", status: "ACTIVE", total: 12000000, markup: 2000000, price: 10000000, downPayment: 0, purchasePrice: 8000000, payoffDiscount: 0, investorId: null, payments: [], ...o,
});

describe("распределение капитала инвесторов", () => {
  it("делит договор пропорционально свободному капиталу, сумма точная до копейки", () => {
    const f = allocateFunding(1000001, [
      { investorId: "a", available: 3000000, profitShareBp: 7000 },
      { investorId: "b", available: 1000000, profitShareBp: 5000 },
    ]);
    expect(f.reduce((s, x) => s + x.amount, 0)).toBe(1000001);
    expect(f.find((x) => x.investorId === "a")!.amount).toBe(750001);
    expect(f.find((x) => x.investorId === "b")!.amount).toBe(250000);
    expect(f.find((x) => x.investorId === "b")!.profitShareBp).toBe(5000);
  });
  it("если свободного меньше, чем нужно, вкладывается всё свободное, остальное — деньги компании", () => {
    const f = allocateFunding(1000000, [{ investorId: "a", available: 300000, profitShareBp: 7000 }, { investorId: "b", available: 0, profitShareBp: 7000 }]);
    expect(f).toEqual([{ investorId: "a", amount: 300000, sharePpm: 300000, profitShareBp: 7000 }]);
  });
  it("нет денег — нет распределения", () => {
    expect(allocateFunding(1000, [])).toEqual([]);
    expect(allocateFunding(0, [{ investorId: "a", available: 5, profitShareBp: 1 }])).toEqual([]);
  });
  it("нужно вложить закупку минус первый взнос", () => {
    expect(fundingNeed({ purchasePrice: 8000000, price: 10000000, downPayment: 1000000 })).toBe(7000000);
    expect(fundingNeed({ purchasePrice: 0, price: 10000000, downPayment: 1000000 })).toBe(9000000);
  });
});

describe("сводка по инвестору", () => {
  const inv = { id: "a", profitShareBp: 7000 };
  it("прежний режим (инвестор в договоре) считает прибыль так же, как раньше", () => {
    const c = contract({ investorId: "a", payments: [{ amount: 6000000 }] });
    const s = summarizeInvestor(inv, [c], [{ type: "INVESTOR_IN", amount: 8000000, investorId: "a" }]);
    expect(s.accrued).toBe(shareOf(realizedProfit(c, 6000000), 7000));
    expect(s.balance).toBe(8000000 + s.accrued);
  });
  it("доля в договоре, капитал в работе и свободный капитал", () => {
    const c = contract({ fundings: [{ investorId: "a", amount: 4000000, sharePpm: PPM / 2, profitShareBp: 7000 }], payments: [{ amount: 6000000 }] });
    expect(repaidFraction(c)).toBe(0.5);
    const s = summarizeInvestor(inv, [c], [{ type: "INVESTOR_IN", amount: 5000000, investorId: "a" }]);
    const profit = shareOf(Math.round(realizedProfit(c, 6000000) / 2), 7000);
    expect(s.accrued).toBe(profit);
    expect(s.inDeals).toBe(2000000);
    expect(s.returned).toBe(2000000);
    expect(s.free).toBe(5000000 + profit - 2000000);
    // прибыль по умолчанию идёт «к выплате», а не в оборот
    expect(s.payable).toBe(profit);
    expect(s.available).toBe(s.free - profit);
  });
  it("авто-реинвест прибыли оставляет её в обороте; пауза убирает из новых сделок", () => {
    const c = contract({ fundings: [{ investorId: "a", amount: 4000000, sharePpm: PPM / 2, profitShareBp: 7000 }], payments: [{ amount: 6000000 }] });
    const tx = [{ type: "INVESTOR_IN", amount: 5000000, investorId: "a" }];
    const s = summarizeInvestor({ ...inv, autoReinvestProfit: true }, [c], tx);
    expect(s.payable).toBe(0);
    expect(s.available).toBe(s.free);
    expect(summarizeInvestor({ ...inv, autoReinvestProfit: true, paused: true }, [c], tx).available).toBe(0);
  });
  it("без реинвеста возвратов вернувшийся капитал тоже к выплате; выплата уменьшает очередь", () => {
    const c = contract({ status: "CLOSED", fundings: [{ investorId: "a", amount: 4000000, sharePpm: PPM / 2, profitShareBp: 7000 }], payments: [{ amount: 12000000 }] });
    const s = summarizeInvestor({ ...inv, autoReinvestReturns: false }, [c], [{ type: "INVESTOR_IN", amount: 4000000, investorId: "a" }, { type: "INVESTOR_OUT", amount: -1000000, investorId: "a" }]);
    const profit = positionOf(c, c.fundings![0]).profit;
    expect(s.inDeals).toBe(0);
    expect(s.payable).toBe(profit + 4000000 - 1000000);
    expect(s.payable).toBe(s.free);
  });
  it("отменённый договор не даёт прибыли", () => {
    const c = contract({ status: "CANCELLED", investorId: "a", payments: [{ amount: 1000 }] });
    expect(summarizeInvestor(inv, [c], []).accrued).toBe(0);
  });
  it("доли капитала", () => {
    const m = capitalShares([{ id: "a", balance: 300 }, { id: "b", balance: 100 }, { id: "c", balance: -5 }]);
    expect(m.get("a")).toBe(7500);
    expect(m.get("c")).toBe(0);
  });
});

describe("гибкий срок в днях", () => {
  it("платежи каждые 14 дней", () => {
    const s = generateSchedule(1000000, 4, d("2026-01-10"), 100, 14);
    expect(s.map((x) => toISODate(x.dueDate))).toEqual(["2026-01-10", "2026-01-24", "2026-02-07", "2026-02-21"]);
  });
  it("наценка всегда за весь срок, даже если пришёл старый period=MONTH", () => {
    expect(termInMonths(6, 15)).toBe(3);
    const c = calcContract({ price: 1000000, downPayment: 0, termMonths: 6, intervalDays: 15, markupBp: 500, period: "MONTH" });
    expect(c.markup).toBe(50000);
    expect(c.amounts).toHaveLength(6);
  });
  it("проверка шага", () => {
    expect(() => validateInterval(10, 0)).toThrow();
    expect(() => validateInterval(400, 7)).toThrow();
    expect(() => validateInterval(10, 7)).not.toThrow();
    expect(() => validateInterval(10, null)).not.toThrow();
  });
});

describe("должники", () => {
  const today = d("2026-12-16");
  const at = (s: string) => new Date(s + "T09:00:00Z");
  it("без контакта и связаться сегодня", () => {
    const s = debtorStatus({ overdueAmount: 100, contacts: [], payments: [], today });
    expect(s.noContact).toBe(true);
    expect(s.contactToday).toBe(true);
    expect(s.reason).toBe("ещё не связывались");
  });
  it("действующее обещание — не дёргаем", () => {
    const s = debtorStatus({ overdueAmount: 100, contacts: [{ type: "PROMISE", createdAt: at("2026-12-15"), promiseDate: d("2026-12-18"), promiseAmount: 100 }], payments: [], today });
    expect(s.promised).toBe(true);
    expect(s.contactToday).toBe(false);
  });
  it("нарушенное обещание", () => {
    const s = debtorStatus({ overdueAmount: 100, contacts: [{ type: "PROMISE", createdAt: at("2026-12-10"), promiseDate: d("2026-12-14"), promiseAmount: 500 }], payments: [{ date: d("2026-12-12"), amount: 200 }], today });
    expect(s.broken).toBe(true);
    expect(s.reason).toBe("обещание нарушено");
  });
  it("выполненное обещание", () => {
    const s = debtorStatus({ overdueAmount: 0, contacts: [{ type: "PROMISE", createdAt: at("2026-12-10"), promiseDate: d("2026-12-14"), promiseAmount: 500 }], payments: [{ date: d("2026-12-13"), amount: 500 }], today });
    expect(s.promiseKept).toBe(true);
    expect(s.broken).toBe(false);
  });
  it("приоритет обзвона", () => {
    expect(riskScore(100000, 10)).toBe(10000);
    expect(riskScore(100000, 0)).toBe(1000);
  });
});

describe("отчёты", () => {
  const today = d("2026-12-16");
  it("просрочка по давности", () => {
    const b = agingBuckets([{ overdueAmount: 100, overdueDays: 3 }, { overdueAmount: 50, overdueDays: 45 }, { overdueAmount: 70, overdueDays: 200 }, { overdueAmount: 0, overdueDays: 0 }]);
    expect(b.map((x) => x.sum)).toEqual([100, 0, 50, 0, 70]);
  });
  it("надёжность клиента", () => {
    const m = clientReliability([{ clientId: "x", status: "ACTIVE", schedule: [
      { dueDate: d("2026-10-01"), amount: 10, paidAmount: 10, paidAt: d("2026-09-30") },
      { dueDate: d("2026-11-01"), amount: 10, paidAmount: 10, paidAt: d("2026-11-05") },
      { dueDate: d("2026-12-01"), amount: 10, paidAmount: 0, paidAt: null },
      { dueDate: d("2027-01-01"), amount: 10, paidAmount: 0, paidAt: null },
    ] }], today);
    const r = m.get("x")!;
    expect([r.due, r.onTime, r.late, r.unpaid, r.scorePct, r.grade]).toEqual([3, 1, 1, 1, 33, "risk"]);
  });
  it("новые и повторные", () => {
    const r = newVsRepeat([{ clientId: "a", status: "ACTIVE", startDate: d("2026-01-01") }, { clientId: "a", status: "ACTIVE", startDate: d("2026-12-05") }, { clientId: "b", status: "ACTIVE", startDate: d("2026-12-06") }], d("2026-12-01"), today);
    expect(r).toEqual({ total: 2, repeat: 1, fresh: 1 });
  });
  it("продажи по месяцам", () => {
    const s = salesByMonth([{ status: "ACTIVE", startDate: d("2026-12-02"), total: 300, price: 200, markup: 100, purchasePrice: 0 }, { status: "CANCELLED", startDate: d("2026-12-03"), total: 999, price: 1, markup: 1, purchasePrice: 0 }], today, 2);
    expect(s[1]).toEqual({ key: "2026-12", count: 1, total: 300, markup: 100, avg: 300 });
    expect(s[0].count).toBe(0);
  });
  it("долг поставщику", () => {
    const r = supplierDebt("s", [{ supplierId: "s", status: "ACTIVE", purchasePrice: 1000 }, { supplierId: "s", status: "CANCELLED", purchasePrice: 500 }], [{ supplierId: "s", type: "SUPPLIER_PAYMENT", amount: -300 }, { supplierId: "s", type: "PURCHASE", amount: -200 }]);
    expect(r).toEqual({ purchased: 1000, paid: 500, debt: 500 });
  });
});

describe("чек-лист запуска", () => {
  it("шаги отмечаются по данным", () => {
    const s = onboardingSteps({ cashboxes: 1, tariffs: 0, requisites: 0, clients: 2, contracts: 0, staff: 0 });
    expect(s.filter((x) => x.done).map((x) => x.key)).toEqual(["cashbox", "client"]);
  });
});
