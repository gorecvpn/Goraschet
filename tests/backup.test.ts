import { describe, it, expect } from "vitest";
import { vi } from "vitest";
vi.mock("../src/lib/db", () => ({ prisma: {} }));
import { isOrgBackupDue, sanitizeBackup, sanitizeTelegramError } from "../src/lib/backup";

// 2026-12-21 — понедельник. 00:00 UTC = 03:00 МСК.
const msk = (iso: string) => new Date(iso + "+03:00");
const base = { backupTelegramEnabled: true, backupTelegramSchedule: "DAILY", backupTelegramHour: 3, lastTelegramBackupAt: null as Date | null };

describe("isOrgBackupDue", () => {
  it("выключено или вручную — никогда", () => {
    expect(isOrgBackupDue({ ...base, backupTelegramEnabled: false }, msk("2026-12-21T10:00:00"))).toBe(false);
    expect(isOrgBackupDue({ ...base, backupTelegramSchedule: "MANUAL" }, msk("2026-12-21T10:00:00"))).toBe(false);
  });
  it("DAILY: до часа — нет, после — да, повтор в тот же день — нет", () => {
    expect(isOrgBackupDue(base, msk("2026-12-22T02:59:00"))).toBe(false);
    expect(isOrgBackupDue(base, msk("2026-12-22T03:00:00"))).toBe(true);
    expect(isOrgBackupDue({ ...base, lastTelegramBackupAt: msk("2026-12-22T03:01:00") }, msk("2026-12-22T15:00:00"))).toBe(false);
    expect(isOrgBackupDue({ ...base, lastTelegramBackupAt: msk("2026-12-21T23:30:00") }, msk("2026-12-22T04:00:00"))).toBe(true);
  });
  it("WEEKLY: понедельник или 7 дней с последней отправки", () => {
    const w = { ...base, backupTelegramSchedule: "WEEKLY" };
    expect(isOrgBackupDue(w, msk("2026-12-21T05:00:00"))).toBe(true);
    expect(isOrgBackupDue(w, msk("2026-12-22T05:00:00"))).toBe(false);
    expect(isOrgBackupDue({ ...w, lastTelegramBackupAt: msk("2026-12-14T03:00:00") }, msk("2026-12-22T05:00:00"))).toBe(true);
    expect(isOrgBackupDue({ ...w, lastTelegramBackupAt: msk("2026-12-21T03:00:00") }, msk("2026-12-21T20:00:00"))).toBe(false);
  });
});

describe("sanitizeBackup", () => {
  it("удаляет секреты на любой глубине", () => {
    const out = sanitizeBackup({ organization: { name: "A", reminderTelegramToken: "x", backupTelegramBotToken: "y" }, users: [{ name: "B", passwordHash: "h", recoveryCodeHashes: ["c"] }], ok: 1 });
    const s = JSON.stringify(out);
    expect(s).not.toMatch(/Token|passwordHash|recoveryCode/);
    expect(s).toContain("\"name\":\"A\"");
  });
  it("не пишет токен в текст ошибки", () => {
    expect(sanitizeTelegramError("fail https://api.telegram.org/bot123456:ABCdef_ghi/sendDocument", "123456:ABCdef_ghi")).not.toContain("ABCdef");
  });
});
