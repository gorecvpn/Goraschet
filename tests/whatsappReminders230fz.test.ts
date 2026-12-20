import { describe, it, expect } from "vitest";
import {
  isWithin230FzWindow,
  maskSecretInText,
  normalizeWhatsappProvider,
  buildAutoWhatsappReminderDedupeKey,
  FZ230_MAX_OVERDUE_PER_DAY,
} from "../src/lib/remindersPure";
import { BACKUP_FORBIDDEN_KEYS, sanitizeBackup } from "../src/lib/backup";

describe("WhatsApp reminders & 230-FZ", () => {
  it("разрешает отправку просрочек строго в окне 10:00–18:00 МСК", () => {
    // 09:59 МСК = 06:59 UTC -> запрещено
    expect(isWithin230FzWindow(new Date("2026-12-20T06:59:00Z"))).toBe(false);
    // 10:00 МСК = 07:00 UTC -> разрешено
    expect(isWithin230FzWindow(new Date("2026-12-20T07:00:00Z"))).toBe(true);
    // 17:59 МСК = 14:59 UTC -> разрешено
    expect(isWithin230FzWindow(new Date("2026-12-20T14:59:00Z"))).toBe(true);
    // 18:00 МСК = 15:00 UTC -> запрещено
    expect(isWithin230FzWindow(new Date("2026-12-20T15:00:00Z"))).toBe(false);
    // 23:30 МСК = 20:30 UTC -> запрещено
    expect(isWithin230FzWindow(new Date("2026-12-20T20:30:00Z"))).toBe(false);
    expect(FZ230_MAX_OVERDUE_PER_DAY).toBe(2);
  });

  it("маскирует секретный токен в тексте ошибок и нормализует провайдера", () => {
    expect(maskSecretInText("Error with token sec_12345_abc in URL", "sec_12345_abc")).toBe(
      "Error with token [REDACTED] in URL"
    );
    expect(normalizeWhatsappProvider("green_api")).toBe("GREEN_API");
    expect(normalizeWhatsappProvider("WEBHOOK")).toBe("WEBHOOK");
    expect(normalizeWhatsappProvider("unknown")).toBe("NONE");
    expect(buildAutoWhatsappReminderDedupeKey("p1", "GENTLE_OVERDUE", "2026-12-20")).toBe(
      "p1:GENTLE_OVERDUE:2026-12-20:wa"
    );
  });

  it("удаляет reminderWhatsappToken при очистке бэкапа (sanitizeBackup)", () => {
    expect(BACKUP_FORBIDDEN_KEYS).toContain("reminderWhatsappToken");
    const cleaned = sanitizeBackup({
      organization: {
        id: "org1",
        name: "ГораСчёт",
        reminderWhatsappEnabled: true,
        reminderWhatsappToken: "super-secret-wa-token",
        reminderTelegramToken: "123456:AAsecret",
      },
    });
    expect("reminderWhatsappToken" in cleaned.organization).toBe(false);
    expect("reminderTelegramToken" in cleaned.organization).toBe(false);
    expect(cleaned.organization.name).toBe("ГораСчёт");
  });
});
