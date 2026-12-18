import { describe, it, expect } from "vitest";
import { parsePassportSide, sniffImageMime, normalizeVerificationStatus } from "../src/lib/passport";
import { isBuyerDealFinished, isSellerDealFinished } from "../src/lib/personDeals";

describe("passport helpers", () => {
  it("parses sides", () => {
    expect(parsePassportSide("main")).toBe("MAIN");
    expect(parsePassportSide("Registration")).toBe("REGISTRATION");
    expect(parsePassportSide("other")).toBeNull();
    expect(parsePassportSide(null)).toBeNull();
  });
  it("sniffs image types", () => {
    expect(sniffImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageMime(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImageMime(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe("image/webp");
    expect(sniffImageMime(new Uint8Array([0x3c, 0x73, 0x76, 0x67]))).toBeNull();
  });
  it("normalizes status", () => {
    expect(normalizeVerificationStatus("VERIFIED")).toBe("VERIFIED");
    expect(normalizeVerificationStatus("x")).toBe("NONE");
  });
});

describe("completed deals in /me", () => {
  const c = (status: string, total: number, down: number, paid: number[]) => ({
    status, total, downPayment: down, schedule: paid.map((p) => ({ paidAmount: p })),
  });
  it("buyer: fully paid contract is finished", () => {
    expect(isBuyerDealFinished({ status: "COMPLETED", contract: c("ACTIVE", 6000000, 0, [3000000, 3000000]) })).toBe(true);
  });
  it("buyer: completed deal still being paid stays active", () => {
    expect(isBuyerDealFinished({ status: "COMPLETED", contract: c("ACTIVE", 12000000, 0, [0, 0]) })).toBe(false);
  });
  it("buyer: closed contract is finished, cancelled deal is finished", () => {
    expect(isBuyerDealFinished({ status: "COMPLETED", contract: c("CLOSED", 100, 0, [0]) })).toBe(true);
    expect(isBuyerDealFinished({ status: "CANCELLED", contract: null })).toBe(true);
    expect(isBuyerDealFinished({ status: "OPEN_FOR_OFFERS", contract: null })).toBe(false);
  });
  it("seller: completed or cancelled is finished", () => {
    expect(isSellerDealFinished({ status: "COMPLETED" })).toBe(true);
    expect(isSellerDealFinished({ status: "CANCELLED" })).toBe(true);
    expect(isSellerDealFinished({ status: "COMPANY_SELECTED" })).toBe(false);
  });
});
