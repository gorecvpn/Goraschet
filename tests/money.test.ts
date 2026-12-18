import { describe, it, expect } from "vitest";
import { moveDue, canSendDebtMessage, pickTariff, scoreApplication, calcContract, generateSchedule, allocate, overdueInfo, earlyPayoff, parseRub, formatRub, splitAmounts, realizedProfit, parsePercentBp } from "../src/lib/money";
import { parseDate, addMonths, toISODate } from "../src/lib/dates";
import { normalizePhone, normalizePassport, renderTemplate } from "../src/lib/normalize";

const d = parseDate;

describe("parse/format", () => {
  it("parses rubles to kopecks", () => {
    expect(parseRub("12 345,50")).toBe(1234550);
    expect(parseRub("100")).toBe(10000);
    expect(parseRub("0.5")).toBe(50);
    expect(parseRub("")).toBe(0);
    expect(() => parseRub("abc")).toThrow();
    expect(() => parseRub("1.234")).toThrow();
  });
  it("formats", () => {
    expect(formatRub(1234550)).toBe("12\u00a0345,50\u00a0₽");
    expect(formatRub(100000)).toBe("1\u00a0000\u00a0₽");
    expect(formatRub(-500)).toBe("−5\u00a0₽");
  });
  it("percent", () => {
    expect(parsePercentBp("25")).toBe(2500);
    expect(parsePercentBp("12,5")).toBe(1250);
  });
});

describe("calcContract", () => {
  it("fixes markup on remainder after down payment", () => {
    const c = calcContract({ price: 6000000, downPayment: 1000000, termMonths: 10, markupBp: 2000 });
    expect(c.markup).toBe(1000000);
    expect(c.total).toBe(7000000);
    expect(c.financed).toBe(6000000);
    expect(c.monthly).toBe(600000);
    expect(c.lastPayment).toBe(600000);
  });
  it("manual markup overrides percent", () => {
    const c = calcContract({ price: 1000000, downPayment: 0, termMonths: 3, markupBp: 5000, markupOverride: 150000 });
    expect(c.markup).toBe(150000);
    expect(c.total).toBe(1150000);
  });
  it("validates", () => {
    expect(() => calcContract({ price: 0, downPayment: 0, termMonths: 3 })).toThrow();
    expect(() => calcContract({ price: 100, downPayment: 200, termMonths: 3 })).toThrow();
    expect(() => calcContract({ price: 100, downPayment: 0, termMonths: 0 })).toThrow();
  });
});

describe("schedule", () => {
  it("splits with remainder in the last payment and sums exactly", () => {
    const a = splitAmounts(1000000, 3);
    expect(a).toEqual([333300, 333300, 333400]);
    expect(a.reduce((s, x) => s + x, 0)).toBe(1000000);
  });
  it("small totals without rounding", () => {
    expect(splitAmounts(250, 3, 1)).toEqual([83, 83, 84]);
    expect(splitAmounts(250, 3).reduce((s, x) => s + x, 0)).toBe(250);
    expect(splitAmounts(0, 3)).toEqual([]);
  });
  it("monthly dates clamp to end of month and keep anchor day", () => {
    const s = generateSchedule(1200000, 4, d("2026-01-31"));
    expect(s.map((x) => toISODate(x.dueDate))).toEqual(["2026-01-31", "2026-02-28", "2026-03-31", "2026-04-30"]);
    expect(s.reduce((a, x) => a + x.amount, 0)).toBe(1200000);
    expect(toISODate(addMonths(d("2028-01-31"), 1))).toBe("2028-02-29");
  });
});

describe("allocate", () => {
  const items = [{ amount: 1000 }, { amount: 1000 }, { amount: 1000 }];
  it("partial payments fill oldest first", () => {
    const r = allocate(items, [{ amount: 600, date: d("2026-01-10") }, { amount: 700, date: d("2026-02-05") }]);
    expect(r.paid).toEqual([1000, 300, 0]);
    expect(toISODate(r.paidAt[0]!)).toBe("2026-02-05");
    expect(r.paidAt[1]).toBeNull();
    expect(r.overpaid).toBe(0);
  });
  it("sorts by date and reports overpayment", () => {
    const r = allocate(items, [{ amount: 2500, date: d("2026-03-01") }, { amount: 1000, date: d("2026-01-01") }]);
    expect(r.paid).toEqual([1000, 1000, 1000]);
    expect(toISODate(r.paidAt[0]!)).toBe("2026-01-01");
    expect(toISODate(r.paidAt[2]!)).toBe("2026-03-01");
    expect(r.overpaid).toBe(500);
  });
});

describe("overdue", () => {
  const sched = [
    { dueDate: d("2026-01-15"), amount: 1000, paidAmount: 1000 },
    { dueDate: d("2026-02-15"), amount: 1000, paidAmount: 400 },
    { dueDate: d("2026-03-15"), amount: 1000, paidAmount: 0 },
    { dueDate: d("2026-04-15"), amount: 1000, paidAmount: 0 },
  ];
  it("counts overdue amount and days from the oldest unpaid due date, no penalties", () => {
    const o = overdueInfo(sched, d("2026-03-20"));
    expect(o.overdueAmount).toBe(1600);
    expect(o.overdueCount).toBe(2);
    expect(o.overdueDays).toBe(33);
    expect(o.remaining).toBe(2600);
    expect(toISODate(o.nextDue!.dueDate)).toBe("2026-04-15");
  });
  it("payment due today is not overdue", () => {
    const o = overdueInfo(sched, d("2026-02-15"));
    expect(o.overdueAmount).toBe(0);
    expect(o.overdueDays).toBe(0);
    expect(o.nextDue!.amount).toBe(600);
  });
});

describe("early payoff and profit", () => {
  it("discount is optional and bounded", () => {
    expect(earlyPayoff(50000, 5000)).toEqual({ toPay: 45000, discount: 5000 });
    expect(() => earlyPayoff(100, 200)).toThrow();
  });
  it("profit is the margin share of collected money", () => {
    const c = { total: 120000, markup: 20000, purchasePrice: 80000, payoffDiscount: 0 };
    expect(realizedProfit(c, 60000)).toBe(20000);
    expect(realizedProfit({ ...c, purchasePrice: 0 }, 60000)).toBe(10000);
  });
});

describe("normalize", () => {
  it("phones and passports", () => {
    expect(normalizePhone("8 (928) 123-45-67")).toBe("79281234567");
    expect(normalizePhone("+7 928 123 45 67")).toBe("79281234567");
    expect(normalizePhone("9281234567")).toBe("79281234567");
    expect(normalizePassport("96 15 123456")).toBe("9615123456");
    expect(renderTemplate("Привет, {client}! {x}", { client: "Ахмед" })).toBe("Привет, Ахмед! {x}");
  });
});

describe("calculator modes (как в публичном примере: 98 000, взнос 20 000, наценка 24% за весь срок, 6 мес)", () => {
  it("total-term rate on remainder", () => {
    const c = calcContract({ price: 9800000, downPayment: 2000000, termMonths: 6, markupBp: 2400, period: "TERM", base: "REMAINDER", roundTo: 100 });
    expect(c.markup).toBe(1872000);
    expect(c.total).toBe(11672000);
    expect(c.financed).toBe(9672000);
    expect(c.monthly).toBe(1612000);
    expect(c.amounts.reduce((s, x) => s + x, 0)).toBe(c.financed);
  });
  it("rate from full price", () => {
    const c = calcContract({ price: 100000, downPayment: 50000, termMonths: 2, markupBp: 1000, base: "PRICE" });
    expect(c.markup).toBe(10000);
  });
  it("equal payments adjust markup slightly", () => {
    const c = calcContract({ price: 1000000, downPayment: 0, termMonths: 3, markupBp: 1000, roundTo: 10000, mode: "EQUAL" });
    expect(new Set(c.amounts).size).toBe(1);
    expect(c.amounts[0] * 3).toBe(c.financed);
    expect(Math.abs(c.markup - 100000)).toBeLessThanOrEqual(15000);
  });
  it("rounding to 1000 rub puts difference in last payment", () => {
    const c = calcContract({ price: 10000000, downPayment: 0, termMonths: 7, markupBp: 0, roundTo: 100000 });
    expect(c.amounts.slice(0, 6).every((x) => x === 1400000)).toBe(true);
    expect(c.lastPayment).toBe(10000000 - 6 * 1400000);
  });
});

describe("tariffs", () => {
  const tariffs = [
    { id: "a", minMonths: 1, maxMonths: 6, minDownBp: 0, isDefault: true, active: true },
    { id: "b", minMonths: 1, maxMonths: 6, minDownBp: 3000, isDefault: false, active: true },
    { id: "c", minMonths: 7, maxMonths: 12, minDownBp: 0, isDefault: false, active: true },
  ];
  it("picks by term and down share", () => {
    expect(pickTariff(tariffs, 6, 1000, 0)!.id).toBe("a");
    expect(pickTariff(tariffs, 6, 1000, 300)!.id).toBe("b");
    expect(pickTariff(tariffs, 10, 1000, 0)!.id).toBe("c");
    expect(pickTariff(tariffs, 24, 1000, 0)).toBeNull();
  });
});

describe("moveDue", () => {
  const items = [
    { dueDate: d("2026-01-10"), amount: 1000, paidAmount: 1000 },
    { dueDate: d("2026-02-10"), amount: 1000, paidAmount: 300 },
    { dueDate: d("2026-03-10"), amount: 1000, paidAmount: 0 },
  ];
  it("moves only the unpaid remainder, keeps others", () => {
    const r = moveDue(items, 1, d("2026-02-25"));
    expect(r.map((x) => [toISODate(x.dueDate), x.amount])).toEqual([["2026-01-10", 1000], ["2026-02-10", 300], ["2026-02-25", 700], ["2026-03-10", 1000]]);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBe(3000);
  });
  it("moves whole unpaid item", () => {
    const r = moveDue(items, 2, d("2026-04-01"));
    expect(toISODate(r[2].dueDate)).toBe("2026-04-01");
    expect(() => moveDue(items, 0, d("2026-04-01"))).toThrow();
  });
});

describe("230-FZ limits", () => {
  const now = new Date("2026-03-20T12:00:00Z");
  it("max 2 per day, 4 per week", () => {
    expect(canSendDebtMessage([], now)).toBe(true);
    expect(canSendDebtMessage([new Date("2026-03-20T08:00:00Z"), new Date("2026-03-20T09:00:00Z")], now)).toBe(false);
    const week = ["2026-03-15", "2026-03-16", "2026-03-17", "2026-03-18"].map((x) => new Date(x + "T10:00:00Z"));
    expect(canSendDebtMessage(week, now)).toBe(false);
    expect(canSendDebtMessage(week.slice(0, 3), now)).toBe(true);
  });
});

describe("scoring", () => {
  it("blacklist hit lowers score", () => {
    const ok = scoreApplication({ monthly: 1000, monthlyIncome: 5000, downPayment: 3000, price: 10000, blacklistHits: 0, guarantors: 1 });
    const bad = scoreApplication({ monthly: 1000, monthlyIncome: 5000, downPayment: 3000, price: 10000, blacklistHits: 1, guarantors: 1 });
    expect(ok.score).toBeGreaterThan(bad.score);
    expect(ok.score).toBeLessThanOrEqual(100);
  });
});
