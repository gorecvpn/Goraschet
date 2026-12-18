import { describe, expect, it } from "vitest";
import {
  antifraudMessage,
  blacklistLookupPairs,
  matchBlacklist,
  normalizeByType,
  normalizeInn,
  normalizePassport,
  normalizePhone,
  validateBlacklistValue,
  type BlacklistRowLike,
} from "../src/lib/antifraudPure";

describe("normalizePhone", () => {
  it("normalizes +7 (928) format", () => {
    expect(normalizePhone("+7 (928) 123-45-67")).toBe("79281234567");
  });
  it("normalizes 8 928 format", () => {
    expect(normalizePhone("8 928 123 45 67")).toBe("79281234567");
    expect(normalizePhone("89281234567")).toBe("79281234567");
  });
  it("normalizes 928 without country code", () => {
    expect(normalizePhone("928 123-45-67")).toBe("79281234567");
    expect(normalizePhone("9281234567")).toBe("79281234567");
  });
  it("handles empty input", () => {
    expect(normalizePhone(null)).toBe("");
    expect(normalizePhone(undefined)).toBe("");
  });
});

describe("normalizePassport", () => {
  it("treats spaced series and number as one value", () => {
    expect(normalizePassport("96 15 123456")).toBe("9615123456");
    expect(normalizePassport("96 15 123456")).toBe(normalizePassport("9615123456"));
    expect(normalizePassport("9615 № 123456")).toBe("9615123456");
  });
  it("uppercases letters", () => {
    expect(normalizePassport("ab 1234567")).toBe("AB1234567");
  });
});

describe("normalizeInn", () => {
  it("strips non-digits", () => {
    expect(normalizeInn("ИНН 7707 083893")).toBe("7707083893");
    expect(normalizeInn(" 500100732259 ")).toBe("500100732259");
  });
  it("validates INN length", () => {
    expect(validateBlacklistValue("INN", "7707083893")).toBeNull();
    expect(validateBlacklistValue("INN", "500100732259")).toBeNull();
    expect(validateBlacklistValue("INN", "12345")).not.toBeNull();
  });
  it("normalizeByType dispatches by type", () => {
    expect(normalizeByType("PHONE", "8 (928) 123-45-67")).toBe("79281234567");
    expect(normalizeByType("PASSPORT", "96 15 123456")).toBe("9615123456");
    expect(normalizeByType("INN", "77-07-083893")).toBe("7707083893");
  });
});

describe("matchBlacklist", () => {
  const rows: BlacklistRowLike[] = [
    { type: "PHONE", normalizedValue: "79281234567", rawValue: "+7 928 123-45-67", reason: "Мошенничество", active: true },
    { type: "PASSPORT", normalizedValue: "9615123456", rawValue: "96 15 123456", reason: "Поддельный документ", active: true },
    { type: "INN", normalizedValue: "7707083893", rawValue: "7707083893", reason: "Фиктивная компания", active: true },
    { type: "PHONE", normalizedValue: "79001112233", rawValue: "89001112233", reason: "Снято", active: false },
  ];

  it("matches phone regardless of input format", () => {
    for (const p of ["+7 (928) 123-45-67", "8 928 123 45 67", "9281234567"]) {
      const r = matchBlacklist(rows, { phone: p });
      expect(r.blocked).toBe(true);
      expect(r.entry?.type).toBe("PHONE");
    }
  });

  it("matches passport regardless of spaces", () => {
    const r = matchBlacklist(rows, { passport: "96 15 123456" });
    expect(r.blocked).toBe(true);
    expect(r.entry?.reason).toBe("Поддельный документ");
  });

  it("matches INN", () => {
    expect(matchBlacklist(rows, { inn: "7707 083893" }).blocked).toBe(true);
  });

  it("does not match inactive entries", () => {
    expect(matchBlacklist(rows, { phone: "8 900 111-22-33" }).blocked).toBe(false);
  });

  it("does not match unknown values or empty query", () => {
    expect(matchBlacklist(rows, { phone: "+7 999 000-00-00", passport: "1111 222222" })).toEqual({ blocked: false });
    expect(matchBlacklist(rows, {})).toEqual({ blocked: false });
  });

  it("does not confuse types (passport digits equal to a phone are not matched)", () => {
    expect(matchBlacklist(rows, { passport: "79281234567" }).blocked).toBe(false);
  });

  it("builds lookup pairs only for usable values", () => {
    expect(blacklistLookupPairs({ phone: "123", passport: "96 15 123456", inn: "77" })).toEqual([
      { type: "PASSPORT", normalizedValue: "9615123456" },
    ]);
  });

  it("message is in Russian and mentions ГораСчёт", () => {
    const msg = antifraudMessage({ type: "PHONE", rawValue: "", reason: "" }, "Регистрация недоступна");
    expect(msg).toContain("Регистрация недоступна");
    expect(msg).toContain("чёрном списке платформы ГораСчёт");
  });
});
