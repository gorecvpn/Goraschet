import { describe, expect, it } from "vitest";
import { buildOtpAuthUri, decodeBase32, encodeBase32, generateTotpCode, generateTotpSecret, verifyTotpCode } from "../src/lib/totp";

// RFC 6238 SHA-1 test vector key: ASCII "12345678901234567890"
const RFC_SECRET_B32 = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";

describe("totp (RFC 6238)", () => {
  it("encodes and decodes Base32 round-trip", () => {
    const raw = Buffer.from("12345678901234567890", "ascii");
    expect(encodeBase32(raw)).toBe(RFC_SECRET_B32);
    expect(decodeBase32(RFC_SECRET_B32).toString("ascii")).toBe("12345678901234567890");
  });

  it("generates a 32-char Base32 secret from 20 random bytes", () => {
    const s1 = generateTotpSecret();
    const s2 = generateTotpSecret();
    expect(s1).toMatch(/^[A-Z2-7]{32}$/);
    expect(s2).toMatch(/^[A-Z2-7]{32}$/);
    expect(s1).not.toBe(s2);
  });

  it("matches RFC 6238 SHA-1 6-digit test vectors", () => {
    // Expected 8-digit RFC 6238 SHA-1 values truncated to last 6 digits:
    // T=59 -> 94287082 -> 287082
    // T=1111111109 -> 07081804 -> 081804
    // T=1234567890 -> 89005924 -> 005924
    // T=2000000000 -> 69279037 -> 279037
    expect(generateTotpCode(RFC_SECRET_B32, 59 * 1000)).toBe("287082");
    expect(generateTotpCode(RFC_SECRET_B32, 1111111109 * 1000)).toBe("081804");
    expect(generateTotpCode(RFC_SECRET_B32, 1234567890 * 1000)).toBe("005924");
    expect(generateTotpCode(RFC_SECRET_B32, 2000000000 * 1000)).toBe("279037");
  });

  it("builds valid otpauth URI", () => {
    const uri = buildOtpAuthUri(RFC_SECRET_B32, "ismail.1991@yandex.ru");
    expect(uri).toBe(
      "otpauth://totp/GoraSchet:ismail.1991%40yandex.ru?secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ&issuer=GoraSchet&algorithm=SHA1&digits=6&period=30",
    );
  });

  it("verifies codes within ±1 window and strips spaces/hyphens", () => {
    const nowMs = 1_700_000_015_000;
    const prevCode = generateTotpCode(RFC_SECRET_B32, nowMs - 30_000);
    const currCode = generateTotpCode(RFC_SECRET_B32, nowMs);
    const nextCode = generateTotpCode(RFC_SECRET_B32, nowMs + 30_000);
    const farCode = generateTotpCode(RFC_SECRET_B32, nowMs + 90_000);

    expect(verifyTotpCode(RFC_SECRET_B32, currCode, 1, nowMs)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET_B32, prevCode.slice(0, 3) + " " + prevCode.slice(3), 1, nowMs)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET_B32, nextCode.slice(0, 3) + "-" + nextCode.slice(3), 1, nowMs)).toBe(true);
    expect(verifyTotpCode(RFC_SECRET_B32, farCode, 1, nowMs)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET_B32, prevCode, 0, nowMs)).toBe(false);
  });

  it("rejects invalid or wrong-length codes", () => {
    const nowMs = 1_700_000_015_000;
    expect(verifyTotpCode(RFC_SECRET_B32, "", 1, nowMs)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET_B32, "12345", 1, nowMs)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET_B32, "1234567", 1, nowMs)).toBe(false);
    expect(verifyTotpCode(RFC_SECRET_B32, "abcdef", 1, nowMs)).toBe(false);
    expect(verifyTotpCode("INVALID!SECRET", "123456", 1, nowMs)).toBe(false);
  });
});
