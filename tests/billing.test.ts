import { describe, expect, it } from "vitest";
import {
  assertOptionalLimit,
  computeNewSubscriptionEnd,
  computeSubscriptionStatus,
  formatInvoiceNumber,
  suggestInvoiceAmountRub,
} from "../src/lib/billingPure";

describe("computeSubscriptionStatus", () => {
  const now = new Date("2026-12-18T10:00:00Z");

  it("returns active when paidUntil is more than 7 days ahead", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "ACTIVE",
        trialEndsAt: new Date("2026-11-01T00:00:00Z"),
        paidUntil: new Date("2027-01-15T00:00:00Z"),
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("active");
    expect(res.daysLeft).toBeGreaterThan(7);
    expect(res.isTrial).toBe(false);
  });

  it("returns expiring_soon when paidUntil is within 7 days", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "ACTIVE",
        trialEndsAt: new Date("2026-11-01T00:00:00Z"),
        paidUntil: new Date("2026-12-23T00:00:00Z"),
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("expiring_soon");
    expect(res.daysLeft).toBe(5);
    expect(res.isTrial).toBe(false);
  });

  it("returns expired when paidUntil is in the past", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "ACTIVE",
        trialEndsAt: new Date("2026-11-01T00:00:00Z"),
        paidUntil: new Date("2026-12-10T00:00:00Z"),
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("expired");
    expect(res.daysLeft).toBe(0);
  });

  it("returns trial when trialEndsAt is more than 7 days ahead", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date("2026-12-30T00:00:00Z"),
        paidUntil: null,
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("trial");
    expect(res.daysLeft).toBe(12);
    expect(res.isTrial).toBe(true);
  });

  it("returns expiring_soon when trialEndsAt is within 7 days", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "TRIAL",
        trialEndsAt: new Date("2026-12-21T00:00:00Z"),
        paidUntil: null,
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("expiring_soon");
    expect(res.daysLeft).toBe(3);
    expect(res.isTrial).toBe(true);
  });

  it("returns free for SALES_PERCENT billing model without fixed subscription expiry", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "ACTIVE",
        trialEndsAt: new Date("2026-11-01T00:00:00Z"),
        paidUntil: null,
        billingModel: "SALES_PERCENT",
      },
      now,
    );
    expect(res.state).toBe("free");
    expect(res.daysLeft).toBeNull();
  });

  it("returns expired for BLOCKED organizations", () => {
    const res = computeSubscriptionStatus(
      {
        subscriptionStatus: "BLOCKED",
        trialEndsAt: new Date("2027-01-01T00:00:00Z"),
        paidUntil: new Date("2027-01-01T00:00:00Z"),
        billingModel: "SUBSCRIPTION",
      },
      now,
    );
    expect(res.state).toBe("expired");
    expect(res.daysLeft).toBe(0);
  });
});

describe("computeNewSubscriptionEnd", () => {
  const now = new Date("2026-12-18T10:00:00Z");

  it("extends from currentEnd when currentEnd is in the future", () => {
    const currentEnd = new Date("2027-01-10T00:00:00Z");
    const next = computeNewSubscriptionEnd(currentEnd, 3, now);
    expect(next.toISOString().slice(0, 10)).toBe("2027-04-10");
  });

  it("extends from now when currentEnd is in the past or null", () => {
    const past = new Date("2026-11-01T00:00:00Z");
    expect(computeNewSubscriptionEnd(past, 1, now).toISOString().slice(0, 10)).toBe("2027-01-18");
    expect(computeNewSubscriptionEnd(null, 12, now).toISOString().slice(0, 10)).toBe("2027-12-18");
  });

  it("clamps end-of-month dates safely (Jan 31 + 1 month -> Feb 28)", () => {
    const jan31 = new Date("2027-01-31T00:00:00Z");
    expect(computeNewSubscriptionEnd(jan31, 1, now).toISOString().slice(0, 10)).toBe("2027-02-28");
  });
});

describe("formatInvoiceNumber & helpers", () => {
  it("formats invoice numbers with 4-digit zero padding", () => {
    expect(formatInvoiceNumber(2026, 1)).toBe("INV-2026-0001");
    expect(formatInvoiceNumber(2026, 42)).toBe("INV-2026-0042");
    expect(formatInvoiceNumber(2026, 10500)).toBe("INV-2026-10500");
  });

  it("uses yearly price for 12-month period when configured", () => {
    expect(suggestInvoiceAmountRub({ priceMonthlyRub: 9990, priceYearlyRub: 99900 }, 12)).toBe(99900);
    expect(suggestInvoiceAmountRub({ priceMonthlyRub: 9990, priceYearlyRub: 99900 }, 3)).toBe(29970);
    expect(suggestInvoiceAmountRub({ priceMonthlyRub: 9990, priceYearlyRub: 0 }, 12)).toBe(119880);
  });

  it("enforces optional limits only when non-null", () => {
    expect(() => assertOptionalLimit(999, null, "договоров")).not.toThrow();
    expect(() => assertOptionalLimit(14, 15, "договоров")).not.toThrow();
    expect(() => assertOptionalLimit(15, 15, "договоров")).toThrow(/Лимит тарифа/);
  });
});
