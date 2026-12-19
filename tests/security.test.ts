import { describe, it, expect } from "vitest";
import { isBlockedIp, assertSafeWebhookUrl } from "../src/lib/ssrf";
import { ipFromHeaders } from "../src/lib/ip";
import { detectImageMime } from "../src/lib/photos";

describe("ssrf", () => {
  it("blocks internal ips", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.5", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1"]) expect(isBlockedIp(ip)).toBe(true);
    expect(isBlockedIp("8.8.8.8")).toBe(false);
  });
  it("rejects http and localhost", async () => {
    await expect(assertSafeWebhookUrl("http://example.com")).rejects.toThrow();
    await expect(assertSafeWebhookUrl("https://localhost/x")).rejects.toThrow();
    await expect(assertSafeWebhookUrl("https://127.0.0.1/x")).rejects.toThrow();
  });
});

describe("ip", () => {
  it("prefers x-real-ip, else last xff", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
    expect(ipFromHeaders(h({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "6.6.6.6" }))).toBe("1.1.1.1");
    expect(ipFromHeaders(h({ "x-forwarded-for": "6.6.6.6, 2.2.2.2" }))).toBe("2.2.2.2");
  });
});

describe("photo magic bytes", () => {
  it("detects", () => {
    expect(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectImageMime(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(detectImageMime(Buffer.from("RIFF0000WEBPVP8 "))).toBe("image/webp");
    expect(detectImageMime(Buffer.from("<svg>"))).toBe(null);
  });
});
