import { describe, expect, it } from "vitest";
import {
  DEFAULT_TELEGRAM_ALERTS_CONFIG,
  escapeTelegramHtml,
  formatTelegramAlertMessage,
  maskTelegramToken,
  parseStoredTelegramConfig,
  validateTelegramConfig,
} from "../src/lib/telegramAlertsPure";

describe("maskTelegramToken", () => {
  it("маскирует стандартный токен бота, оставляя ID и последние 4 символа", () => {
    expect(maskTelegramToken("123456789:AAH_secret_token_WXYZ")).toBe("123456789:•••WXYZ");
  });

  it("возвращает пустую строку для пустого токена", () => {
    expect(maskTelegramToken("")).toBe("");
    expect(maskTelegramToken("   ")).toBe("");
    expect(maskTelegramToken(null)).toBe("");
  });

  it("маскирует короткий секрет после двоеточия без раскрытия", () => {
    expect(maskTelegramToken("99999:abcd")).toBe("99999:•••");
  });
});

describe("validateTelegramConfig", () => {
  it("принимает числовые chatId, супергруппы -100... и @каналы", () => {
    expect(validateTelegramConfig({ enabled: true, botToken: "123456789:AAH_valid_token_12345", chatId: "123456789" })).toEqual({ ok: true });
    expect(validateTelegramConfig({ enabled: true, botToken: "123456789:AAH_valid_token_12345", chatId: "-1001987654321" })).toEqual({ ok: true });
    expect(validateTelegramConfig({ enabled: true, botToken: "123456789:AAH_valid_token_12345", chatId: "@goraschet_alerts" })).toEqual({ ok: true });
  });

  it("отклоняет некорректный chatId", () => {
    const res = validateTelegramConfig({ enabled: false, chatId: "not a chat" });
    expect(res.ok).toBe(false);
  });

  it("отклоняет включённые алерты без токена или chatId", () => {
    expect(validateTelegramConfig({ enabled: true, botToken: "", chatId: "123456789" }).ok).toBe(false);
    expect(validateTelegramConfig({ enabled: true, botToken: "123456789:AAH_valid_token_12345", chatId: "" }).ok).toBe(false);
  });

  it("разрешает пустые поля, если уведомления выключены", () => {
    expect(validateTelegramConfig({ enabled: false, botToken: "", chatId: "" })).toEqual({ ok: true });
  });
});

describe("parseStoredTelegramConfig", () => {
  it("возвращает настройки по умолчанию для пустого или битого JSON", () => {
    expect(parseStoredTelegramConfig(null)).toEqual(DEFAULT_TELEGRAM_ALERTS_CONFIG);
    expect(parseStoredTelegramConfig("{broken")).toEqual(DEFAULT_TELEGRAM_ALERTS_CONFIG);
  });

  it("сохраняет частичные настройки и дополняет недостающие флаги событий", () => {
    const parsed = parseStoredTelegramConfig(
      JSON.stringify({
        enabled: true,
        botToken: "123456:AAH_token_example_99",
        chatId: "-1001234567890",
        events: { blacklistHit: false },
      }),
    );
    expect(parsed.enabled).toBe(true);
    expect(parsed.events.blacklistHit).toBe(false);
    expect(parsed.events.newCompany).toBe(true);
    expect(parsed.events.passportUploaded).toBe(true);
  });
});

describe("formatTelegramAlertMessage", () => {
  const fixedDate = new Date("2026-12-18T09:00:00Z");

  it("форматирует сообщение о новой компании и экранирует HTML", () => {
    const msg = formatTelegramAlertMessage(
      "newCompany",
      { orgName: "ООО <Аль-Барака> & Ко", ownerName: "Исмаил", email: "test@example.com", phone: "+79990001122" },
      fixedDate,
    );
    expect(msg).toContain("ГораСчёт · Новая компания");
    expect(msg).toContain("ООО &lt;Аль-Барака&gt; &amp; Ко");
    expect(msg).toContain("12:00 МСК");
  });

  it("форматирует сообщение о паспорте на проверке", () => {
    const msg = formatTelegramAlertMessage(
      "passportUploaded",
      { fullName: "Ахмед И.", phone: "+79991112233", side: "registration", bothUploaded: true },
      fixedDate,
    );
    expect(msg).toContain("Паспорт на проверке");
    expect(msg).toContain("Страница прописки");
    expect(msg).toContain("Оба фото загружены");
  });

  it("форматирует сообщение об оплаченном счёте", () => {
    const msg = formatTelegramAlertMessage(
      "newInvoicePaid",
      { orgName: "Рассрочка Про", number: "INV-2026-0001", amountRub: 4990, planCode: "pro", periodMonths: 3, adminEmail: "admin@goraschet.ru" },
      fixedDate,
    );
    expect(msg).toContain("Оплачен счёт подписки");
    expect(msg).toContain("INV-2026-0001");
    expect(msg).toContain("pro");
  });

  it("форматирует сообщение о срабатывании чёрного списка", () => {
    const msg = formatTelegramAlertMessage(
      "blacklistHit",
      { type: "PHONE", value: "+79990000000", reason: "Неоплата по договору", context: "Регистрация недоступна" },
      fixedDate,
    );
    expect(msg).toContain("Срабатывание чёрного списка");
    expect(msg).toContain("Телефон");
    expect(msg).toContain("+79990000000");
  });

  it("экранирует спецсимволы HTML", () => {
    expect(escapeTelegramHtml("<b>1 & 2</b>")).toBe("&lt;b&gt;1 &amp; 2&lt;/b&gt;");
  });
});
