import { describe, expect, it } from "vitest";
import {
  MAX_READ_IDS,
  defaultNotificationPrefs,
  mergeReadIds,
  normalizeNotificationPrefs,
} from "../src/lib/notifications";
import {
  generateRecoveryCodes,
  generateSixDigitCode,
  hashRecoveryToken,
  isValidTelegramChatId,
  normalizeRecoveryCode,
} from "../src/lib/passwordRecovery";
import {
  MAX_PHOTO_BYTES,
  categoryLabel,
  decodeBase64Image,
  isValidCategory,
} from "../src/lib/photos";

describe("Notification sync helpers", () => {
  it("normalizes partial/invalid prefs safely", () => {
    const prefs = normalizeNotificationPrefs(
      { overdue: false, upcomingDays: 99, browserAlerts: "yes" },
      3,
    );
    expect(prefs.overdue).toBe(false);
    expect(prefs.dueToday).toBe(true);
    expect(prefs.upcomingDays).toBe(7);
    expect(prefs.browserAlerts).toBe(false);
    expect(defaultNotificationPrefs(0).upcomingDays).toBe(3);
    expect(defaultNotificationPrefs(-5).upcomingDays).toBe(1);
  });

  it("merges and caps read notification IDs", () => {
    const merged = mergeReadIds(["a", "b"], ["b", "c", ""]);
    expect(merged).toEqual(["a", "b", "c"]);

    const many = Array.from({ length: MAX_READ_IDS + 50 }, (_, i) => `id:${i}`);
    const capped = mergeReadIds([], many);
    expect(capped).toHaveLength(MAX_READ_IDS);
    expect(capped[0]).toBe("id:50");
  });
});

describe("Password recovery helpers", () => {
  it("generates 6 unique recovery codes in XXXX-XXXX format", () => {
    const codes = generateRecoveryCodes(6);
    expect(codes).toHaveLength(6);
    expect(new Set(codes).size).toBe(6);
    for (const c of codes) {
      expect(c).toMatch(/^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$/);
    }
  });

  it("normalizes and hashes recovery codes case-insensitively without dashes", () => {
    expect(normalizeRecoveryCode(" ab3k-9m4p ")).toBe("AB3K9M4P");
    expect(hashRecoveryToken("ab3k-9m4p")).toBe(hashRecoveryToken("AB3K 9M4P"));
  });

  it("generates 6-digit Telegram reset codes and validates chat IDs", () => {
    const code = generateSixDigitCode();
    expect(code).toMatch(/^\d{6}$/);
    expect(isValidTelegramChatId("123456789")).toBe(true);
    expect(isValidTelegramChatId("-1001234567890")).toBe(true);
    expect(isValidTelegramChatId("@username")).toBe(false);
    expect(isValidTelegramChatId("12")).toBe(false);
  });
});

describe("Photo helpers", () => {
  it("validates categories and labels for client and contract", () => {
    expect(isValidCategory("client", "PASSPORT_MAIN")).toBe(true);
    expect(isValidCategory("client", "PRODUCT")).toBe(false);
    expect(isValidCategory("contract", "PRODUCT")).toBe(true);
    expect(categoryLabel("client", "PASSPORT_REG")).toBe("Прописка");
    expect(categoryLabel("contract", "RECEIPT")).toBe("Чек / квитанция");
  });

  it("decodes valid base64 data URLs and rejects invalid or oversized payloads", () => {
    const smallBuf = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    const valid = decodeBase64Image("data:image/jpeg;base64," + smallBuf.toString("base64"));
    expect(valid.mimeType).toBe("image/jpeg");
    expect(valid.buffer.length).toBe(4);

    expect(() => decodeBase64Image("data:text/plain;base64,SGVsbG8=")).toThrow();
    const bigBuf = Buffer.alloc(MAX_PHOTO_BYTES + 10, 1);
    expect(() => decodeBase64Image("data:image/jpeg;base64," + bigBuf.toString("base64"))).toThrow();
  });
});
