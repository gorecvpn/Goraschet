import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import {
  buildReminderPushSummary,
  formatPushPayload,
  getVapidPublicKey,
  isWebPushConfigured,
  sendPushToSubscription,
  validatePushEndpoint,
} from "../src/lib/webPush";
import {
  constantTimeEqual,
  createPinConfig,
  isValidPin,
  PWA_LOCK_DEFAULT_TIMEOUT_MS,
  PWA_LOCK_TIMEOUT_5M_MS,
  PWA_LOCK_MAX_ATTEMPTS,
  shouldAutoLockAfterBackground,
  shouldLockoutOnFailedAttempt,
  verifyPinAgainstConfig,
} from "../src/lib/pwaLock";

describe("Feature 1: Web Push helpers", () => {
  const origPub = process.env.VAPID_PUBLIC_KEY;
  const origPriv = process.env.VAPID_PRIVATE_KEY;
  const origSub = process.env.VAPID_SUBJECT;

  beforeEach(() => {
    delete process.env.VAPID_PUBLIC_KEY;
    delete process.env.VAPID_PRIVATE_KEY;
    delete process.env.VAPID_SUBJECT;
  });

  afterEach(() => {
    if (origPub !== undefined) process.env.VAPID_PUBLIC_KEY = origPub;
    else delete process.env.VAPID_PUBLIC_KEY;
    if (origPriv !== undefined) process.env.VAPID_PRIVATE_KEY = origPriv;
    else delete process.env.VAPID_PRIVATE_KEY;
    if (origSub !== undefined) process.env.VAPID_SUBJECT = origSub;
    else delete process.env.VAPID_SUBJECT;
  });

  it("gracefully no-ops when VAPID env vars are missing", async () => {
    expect(isWebPushConfigured()).toBe(false);
    expect(getVapidPublicKey()).toBeNull();

    const res = await sendPushToSubscription(
      { endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: "k1", auth: "a1" },
      { title: "Тест", body: "Привет" },
    );
    expect(res).toEqual({ ok: false, expired: false, skipped: true });
  });

  it("validates push endpoints strictly as HTTPS URLs", () => {
    expect(validatePushEndpoint("https://fcm.googleapis.com/fcm/send/test")).toBe(true);
    expect(validatePushEndpoint("https://web.push.apple.com/Q123")).toBe(true);
    expect(validatePushEndpoint("http://insecure.example.com/push")).toBe(false);
    expect(validatePushEndpoint("javascript:alert(1)")).toBe(false);
    expect(validatePushEndpoint("")).toBe(false);
  });

  it("formats push payload safely with internal URL fallback", () => {
    const json = JSON.parse(
      formatPushPayload({ title: "ГораСчёт", body: "Платёж сегодня", url: "/debtors", tag: "rem" }),
    );
    expect(json).toEqual({
      title: "ГораСчёт",
      body: "Платёж сегодня",
      url: "/debtors",
      tag: "rem",
    });

    const sanitized = JSON.parse(
      formatPushPayload({ title: "", body: "Тест", url: "https://evil.example" }),
    );
    expect(sanitized.title).toBe("ГораСчёт");
    expect(sanitized.url).toBe("/dashboard");
  });

  it("deletes expired subscriptions on 404/410 responses", async () => {
    process.env.VAPID_PUBLIC_KEY = "test-pub-key";
    process.env.VAPID_PRIVATE_KEY = "test-priv-key";
    expect(isWebPushConfigured()).toBe(true);

    const deleteExpired = vi.fn(async () => {});
    const setVapidDetails = vi.fn();
    const sendNotification = vi.fn(async () => {
      const err = new Error("Gone") as Error & { statusCode: number };
      err.statusCode = 410;
      throw err;
    });

    const res = await sendPushToSubscription(
      { endpoint: "https://web.push.apple.com/expired", p256dh: "k1", auth: "a1" },
      { title: "ГораСчёт", body: "Напоминание" },
      {
        setVapidDetails: setVapidDetails as never,
        sendNotification: sendNotification as never,
        deleteExpired,
      },
    );

    expect(res.ok).toBe(false);
    expect(res.expired).toBe(true);
    expect(res.statusCode).toBe(410);
    expect(deleteExpired).toHaveBeenCalledWith("https://web.push.apple.com/expired");
  });

  it("builds concise Russian summary for payment reminders push", () => {
    expect(buildReminderPushSummary({ total: 5, overdue: 2, dueToday: 3 })).toBe(
      "Напоминаний по платежам: 5 (просрочено: 2, сегодня: 3)",
    );
    expect(buildReminderPushSummary({ total: 1 })).toBe("Напоминаний по платежам: 1");
  });
});

describe("Feature 2: Biometric + 4-digit PIN lock", () => {
  it("validates 4-digit PIN strictly", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("0000")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("12345")).toBe(false);
    expect(isValidPin("12ab")).toBe(false);
  });

  it("hashes PIN with random salt and never stores plaintext", async () => {
    const cfg1 = await createPinConfig("4829");
    const cfg2 = await createPinConfig("4829");

    expect(cfg1.enabled).toBe(true);
    expect(cfg1.pinSalt).not.toBe(cfg2.pinSalt);
    expect(cfg1.pinHash).not.toBe(cfg2.pinHash);
    expect(JSON.stringify(cfg1)).not.toContain("4829");

    expect(await verifyPinAgainstConfig("4829", cfg1)).toBe(true);
    expect(await verifyPinAgainstConfig("4828", cfg1)).toBe(false);
    expect(await verifyPinAgainstConfig("0000", cfg1)).toBe(false);
  });

  it("enforces 5-attempt lockout and 5-minute background auto-lock", () => {
    expect(PWA_LOCK_MAX_ATTEMPTS).toBe(5);
    expect(shouldLockoutOnFailedAttempt(4)).toBe(false);
    expect(shouldLockoutOnFailedAttempt(5)).toBe(true);

    const now = 1_700_000_000_000;
    expect(shouldAutoLockAfterBackground(null, now)).toBe(false);
    expect(shouldAutoLockAfterBackground(now - 1000, now, PWA_LOCK_DEFAULT_TIMEOUT_MS)).toBe(true);
    expect(shouldAutoLockAfterBackground(now - 60_000, now, PWA_LOCK_TIMEOUT_5M_MS)).toBe(false);
    expect(shouldAutoLockAfterBackground(now - PWA_LOCK_TIMEOUT_5M_MS, now, PWA_LOCK_TIMEOUT_5M_MS)).toBe(true);
  });

  it("compares strings in constant time", () => {
    expect(constantTimeEqual("abc123", "abc123")).toBe(true);
    expect(constantTimeEqual("abc123", "abc124")).toBe(false);
    expect(constantTimeEqual("abc", "abcd")).toBe(false);
  });
});

describe("Feature 3: Service Worker, Cache-Control & Logout invariants", () => {
  const root = join(__dirname, "..");

  it("sw.js handles push, notificationclick, SKIP_WAITING, and conditional skipWaiting", () => {
    const sw = readFileSync(join(root, "public/sw.js"), "utf8");
    expect(sw).toContain('const CACHE = "goraschet-pwa-v4"');
    expect(sw).toContain('self.addEventListener("push"');
    expect(sw).toContain('self.addEventListener("notificationclick"');
    expect(sw).toContain('event.data.type === "SKIP_WAITING"');
    expect(sw).toContain("if (!self.registration.active)");
  });

  it("next.config.ts serves /sw.js with no-cache, no-store, must-revalidate", () => {
    const cfg = readFileSync(join(root, "next.config.ts"), "utf8");
    expect(cfg).toContain('source: "/sw.js"');
    expect(cfg).toContain("no-cache, no-store, must-revalidate");
  });

  it("LogoutButton clears offline data, PWA lock config, and push subscription", () => {
    const logout = readFileSync(join(root, "src/components/LogoutButton.tsx"), "utf8");
    expect(logout).toContain("clearOfflineData");
    expect(logout).toContain("clearPwaLockConfig");
    expect(logout).toContain("/api/push/subscribe");
  });

  it("reminder runners hook sendPushToOrg safely", () => {
    const rem = readFileSync(join(root, "src/lib/reminders.ts"), "utf8");
    const payRem = readFileSync(join(root, "src/lib/paymentReminders.ts"), "utf8");
    expect(rem).toContain("sendPushToOrg");
    expect(payRem).toContain("sendPushToOrg");
  });
});
