import { describe, expect, it } from "vitest";
import { isStaleServerActionError, shouldAutoReload, STALE_RELOAD_WINDOW_MS } from "../src/lib/stale-action";

describe("устаревшее серверное действие после деплоя", () => {
  it("распознаёт ошибку клиента Next.js", () => {
    const e = new Error("Server Action 60367ef4 was not found on the server.");
    e.name = "UnrecognizedActionError";
    expect(isStaleServerActionError(e)).toBe(true);
    expect(isStaleServerActionError({ message: "Failed to find Server Action 40ce34f1." })).toBe(true);
    expect(isStaleServerActionError({ message: 'Server Action "40ce34f1" was not found on the server.' })).toBe(true);
  });
  it("не трогает обычные ошибки", () => {
    expect(isStaleServerActionError(new Error("Сумма должна быть больше нуля"))).toBe(false);
    expect(isStaleServerActionError(null)).toBe(false);
  });
  it("перезагружает не чаще одного раза за окно", () => {
    const now = 1_000_000;
    expect(shouldAutoReload(null, now)).toBe(true);
    expect(shouldAutoReload(now - 1000, now)).toBe(false);
    expect(shouldAutoReload(now - STALE_RELOAD_WINDOW_MS - 1, now)).toBe(true);
  });
});
