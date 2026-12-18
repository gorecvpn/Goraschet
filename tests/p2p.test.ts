import { describe, it, expect, beforeEach, afterEach } from "vitest";
import bcrypt from "bcryptjs";
import {
  calcP2pOffer,
  calcPlatformFee,
  canBuyerCancel,
  canBuyerConfirmReceipt,
  canBuyerSelectOffer,
  canBuyerSignRemote,
  canCompanyMarkPaid,
  canCompanyOffer,
  canFinalizeDeal,
  canSellerConfirmHandover,
  canSellerRespond,
  formatPublicId,
  formatRuPhone,
  generatePublicIdCandidate,
  generateDealCode,
  isValidPin,
  isValidRuPhone,
  normalizeRuPhone,
  parsePublicId,
} from "../src/lib/p2p";
import { checkSmsRuCallcheck, isSmsRuConfigured, startSmsRuCallcheck } from "../src/lib/smsru";
import { canAccessExchange, effectiveStatus } from "../src/lib/subscription";

describe("Murabaha phone normalization & validation", () => {
  it("normalizes all Russian phone formats to 79XXXXXXXXX", () => {
    expect(normalizeRuPhone("+7 (999) 123-45-67")).toBe("79991234567");
    expect(normalizeRuPhone("8 999 123 45 67")).toBe("79991234567");
    expect(normalizeRuPhone("9991234567")).toBe("79991234567");
    expect(normalizeRuPhone("79991234567")).toBe("79991234567");
  });

  it("validates Russian mobile phones", () => {
    expect(isValidRuPhone("+7 (928) 555-00-11")).toBe(true);
    expect(isValidRuPhone("89285550011")).toBe(true);
    expect(isValidRuPhone("9285550011")).toBe(true);
    expect(isValidRuPhone("12345")).toBe(false);
    expect(isValidRuPhone("+7 495 123-45-67")).toBe(false);
  });

  it("formats normalized phone nicely", () => {
    expect(formatRuPhone("79991234567")).toBe("+7 (999) 123-45-67");
  });
});

describe("7-digit ID & 6-digit PIN", () => {
  it("parses and formats 7-digit IDs with or without dashes", () => {
    expect(parsePublicId("482-9103")).toBe("4829103");
    expect(parsePublicId(" 482 9103 ")).toBe("4829103");
    expect(parsePublicId("123456")).toBeNull();
    expect(parsePublicId("12345678")).toBeNull();
    expect(formatPublicId("4829103")).toBe("482-9103");
  });

  it("generates 7-digit numeric candidates in range 1000000..9999999", () => {
    for (let i = 0; i < 20; i++) {
      const id = generatePublicIdCandidate();
      expect(id).toMatch(/^\d{7}$/);
      expect(Number(id)).toBeGreaterThanOrEqual(1000000);
      expect(Number(id)).toBeLessThanOrEqual(9999999);
    }
  });

  it("validates 6-digit PIN and hashes/verifies with bcrypt", async () => {
    expect(isValidPin("123456")).toBe(true);
    expect(isValidPin("000000")).toBe(true);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12345a")).toBe(false);
    expect(isValidPin("1234567")).toBe(false);

    const hash = await bcrypt.hash("482910", 10);
    expect(await bcrypt.compare("482910", hash)).toBe(true);
    expect(await bcrypt.compare("000000", hash)).toBe(false);
  });
});

describe("SMS.RU Callcheck client", () => {
  const prevApiId = process.env.SMSRU_API_ID;
  beforeEach(() => {
    delete process.env.SMSRU_API_ID;
  });
  afterEach(() => {
    if (prevApiId === undefined) delete process.env.SMSRU_API_ID;
    else process.env.SMSRU_API_ID = prevApiId;
  });

  it("falls back safely to mock mode when SMSRU_API_ID is not configured", async () => {
    expect(isSmsRuConfigured()).toBe(false);
    const res = await startSmsRuCallcheck("+7 928 111-22-33");
    expect(res.isMock).toBe(true);
    expect(res.checkId.startsWith("mock_")).toBe(true);
    expect(await checkSmsRuCallcheck(res.checkId, true)).toBe("PENDING");
  });

  it("calls SMS.RU API and interprets 400/401/402 statuses when configured", async () => {
    process.env.SMSRU_API_ID = "test-key-123";
    expect(isSmsRuConfigured()).toBe(true);

    const mockFetchAdd = (async () =>
      new Response(
        JSON.stringify({
          status: "OK",
          check_id: "chk-999",
          call_phone: "88005553535",
          call_phone_pretty: "8 (800) 555-35-35",
        }),
        { status: 200 },
      )) as unknown as typeof fetch;

    const started = await startSmsRuCallcheck("89281112233", mockFetchAdd);
    expect(started.isMock).toBe(false);
    expect(started.checkId).toBe("chk-999");
    expect(started.callPhonePretty).toBe("8 (800) 555-35-35");

    const makeStatusFetch = (code: string) =>
      (async () => new Response(JSON.stringify({ check_status: code }), { status: 200 })) as unknown as typeof fetch;

    expect(await checkSmsRuCallcheck("chk-999", false, makeStatusFetch("400"))).toBe("PENDING");
    expect(await checkSmsRuCallcheck("chk-999", false, makeStatusFetch("401"))).toBe("VERIFIED");
    expect(await checkSmsRuCallcheck("chk-999", false, makeStatusFetch("402"))).toBe("EXPIRED");
  });
});

describe("Murabaha offer calculation", () => {
  it("calculates fixed Murabaha markup, total, and periodic payments accurately", () => {
    // 100 000 ₽ item, 20 000 ₽ down payment, 25% markup on remainder (80 000 ₽ -> 20 000 ₽), 10 payments
    const calc = calcP2pOffer({
      itemPrice: 100_000_00,
      downPayment: 20_000_00,
      termMonths: 10,
      markupBp: 2500,
    });
    expect(calc.markup).toBe(20_000_00);
    expect(calc.total).toBe(120_000_00);
    expect(calc.financed).toBe(100_000_00);
    expect(calc.monthly).toBe(10_000_00);
    expect(calc.amounts.reduce((a, b) => a + b, 0)).toBe(100_000_00);
  });
});

describe("Platform sales fee calculation (halal simsara, integer bps)", () => {
  const baseDeal = {
    itemPrice: 100_000_00, // 100 000 ₽
    totalWithMarkup: 120_000_00, // 120 000 ₽
    markup: 20_000_00, // 20 000 ₽
  };

  it("returns 0 for SUBSCRIPTION model", () => {
    const r = calcPlatformFee({
      billingModel: "SUBSCRIPTION",
      salesFeeBps: 250,
      salesFeeBase: "TOTAL_WITH_MARKUP",
      ...baseDeal,
    });
    expect(r.applicable).toBe(false);
    expect(r.feeAmount).toBe(0);
  });

  it("calculates exact fee on ITEM_PRICE", () => {
    const r = calcPlatformFee({
      billingModel: "SALES_PERCENT",
      salesFeeBps: 150, // 1.50%
      salesFeeBase: "ITEM_PRICE",
      ...baseDeal,
    });
    expect(r.applicable).toBe(true);
    expect(r.baseAmount).toBe(100_000_00);
    expect(r.feeAmount).toBe(1_500_00); // 1 500 ₽
  });

  it("calculates exact fee on TOTAL_WITH_MARKUP", () => {
    const r = calcPlatformFee({
      billingModel: "HYBRID",
      salesFeeBps: 200, // 2.00%
      salesFeeBase: "TOTAL_WITH_MARKUP",
      ...baseDeal,
    });
    expect(r.applicable).toBe(true);
    expect(r.baseAmount).toBe(120_000_00);
    expect(r.feeAmount).toBe(2_400_00); // 2 400 ₽
  });

  it("calculates exact fee on MARKUP_ONLY", () => {
    const r = calcPlatformFee({
      billingModel: "SALES_PERCENT",
      salesFeeBps: 1000, // 10.00%
      salesFeeBase: "MARKUP_ONLY",
      ...baseDeal,
    });
    expect(r.applicable).toBe(true);
    expect(r.baseAmount).toBe(20_000_00);
    expect(r.feeAmount).toBe(2_000_00); // 2 000 ₽
  });
});

describe("Exchange access & billing status", () => {
  it("allows SALES_PERCENT org even without paidUntil, blocks when BLOCKED or exchangeEnabled=false", () => {
    const past = new Date("2025-01-01T00:00:00Z");
    const now = new Date("2026-12-18T00:00:00Z");

    expect(
      effectiveStatus({ subscriptionStatus: "ACTIVE", trialEndsAt: past, paidUntil: past, billingModel: "SALES_PERCENT" }, now),
    ).toBe("ACTIVE");
    expect(
      canAccessExchange({ subscriptionStatus: "ACTIVE", trialEndsAt: past, paidUntil: null, billingModel: "SALES_PERCENT", exchangeEnabled: true }, now),
    ).toBe(true);
    expect(
      canAccessExchange({ subscriptionStatus: "ACTIVE", trialEndsAt: past, paidUntil: null, billingModel: "SALES_PERCENT", exchangeEnabled: false }, now),
    ).toBe(false);
    expect(
      canAccessExchange({ subscriptionStatus: "BLOCKED", trialEndsAt: past, paidUntil: null, billingModel: "SALES_PERCENT", exchangeEnabled: true }, now),
    ).toBe(false);
  });
});

describe("Murabaha deal state machine guards", () => {
  it("enforces seller confirmation, buyer cancel, company offers, and selection rules", () => {
    expect(canSellerRespond("WAITING_SELLER")).toBe(true);
    expect(canSellerRespond("OPEN_FOR_OFFERS")).toBe(false);

    expect(canBuyerCancel("WAITING_SELLER")).toBe(true);
    expect(canBuyerCancel("OPEN_FOR_OFFERS")).toBe(true);
    expect(canBuyerCancel("COMPANY_SELECTED")).toBe(false);
    expect(canBuyerCancel("COMPLETED")).toBe(false);

    expect(canCompanyOffer("OPEN_FOR_OFFERS")).toBe(true);
    expect(canCompanyOffer("WAITING_SELLER")).toBe(false);
    expect(canCompanyOffer("COMPANY_SELECTED")).toBe(false);

    expect(canBuyerSelectOffer("OPEN_FOR_OFFERS", "PENDING")).toBe(true);
    expect(canBuyerSelectOffer("OPEN_FOR_OFFERS", "WITHDRAWN")).toBe(false);
    expect(canBuyerSelectOffer("COMPANY_SELECTED", "PENDING")).toBe(false);
  });

  it("enforces strict OFFICE and REMOTE closing order", () => {
    const t = new Date();
    // OFFICE can finalize directly once COMPANY_SELECTED
    expect(
      canFinalizeDeal({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "OFFICE",
        buyerSignedAt: null,
        companyPaidSellerAt: null,
        sellerHandoverAt: null,
      }).ok,
    ).toBe(true);

    // REMOTE cannot mark paid before buyer signs
    expect(
      canCompanyMarkPaid({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        buyerSignedAt: null,
        companyPaidSellerAt: null,
      }),
    ).toBe(false);

    // REMOTE buyer signs -> company can mark paid
    expect(
      canBuyerSignRemote({ status: "COMPANY_SELECTED", chosenFulfillmentMode: "REMOTE", buyerSignedAt: null }),
    ).toBe(true);
    expect(
      canCompanyMarkPaid({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        buyerSignedAt: t,
        companyPaidSellerAt: null,
      }),
    ).toBe(true);

    // Seller cannot confirm handover before company pays
    expect(
      canSellerConfirmHandover({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        companyPaidSellerAt: null,
        sellerHandoverAt: null,
      }),
    ).toBe(false);

    // Buyer cannot confirm receipt before company pays
    expect(
      canBuyerConfirmReceipt({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        companyPaidSellerAt: null,
        buyerReceivedAt: null,
      }),
    ).toBe(false);

    // REMOTE finalize requires buyerSignedAt + companyPaidSellerAt + sellerHandoverAt
    expect(
      canFinalizeDeal({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        buyerSignedAt: t,
        companyPaidSellerAt: t,
        sellerHandoverAt: null,
      }).ok,
    ).toBe(false);

    expect(
      canFinalizeDeal({
        status: "COMPANY_SELECTED",
        chosenFulfillmentMode: "REMOTE",
        buyerSignedAt: t,
        companyPaidSellerAt: t,
        sellerHandoverAt: t,
      }).ok,
    ).toBe(true);
  });
});

describe("Murabaha deal code prefix", () => {
  it("generates codes with the MS- prefix (MS-9548YG format)", () => {
    for (let i = 0; i < 200; i++) {
      const code = generateDealCode();
      expect(code).toMatch(/^MS-\d{4}[A-Z]{2}$/);
    }
  });
});
