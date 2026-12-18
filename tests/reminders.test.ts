import { describe, it, expect } from "vitest";
import {
  DEFAULT_TEMPLATE_UPCOMING,
  DEFAULT_TEMPLATE_DUE_TODAY,
  DEFAULT_TEMPLATE_GENTLE_OVERDUE,
  renderReminderTemplate,
  buildWhatsAppUrl,
  buildTelegramShareUrl,
  buildTelegramPhoneUrl,
  classifyPaymentReminder,
  classifyPaymentWindow,
  buildAutoReminderDedupeKey,
  clampReminderDaysBefore,
  formatRubPlain,
  getClientDisplayName,
  mskDateString,
  pickReminderTemplate,
} from "../src/lib/remindersPure";

describe("remindersPure — вежливые халяльные напоминания о платежах", () => {
  it("шаблоны по умолчанию вежливые, без пеней, штрафов, процентов и угроз", () => {
    const all = [
      DEFAULT_TEMPLATE_UPCOMING,
      DEFAULT_TEMPLATE_DUE_TODAY,
      DEFAULT_TEMPLATE_GENTLE_OVERDUE,
    ].join(" ");
    expect(all).toContain("Ассаляму алейкум");
    expect(all).not.toMatch(/пен[яию]|штраф|процент|коллектор|суд|пристав/i);
  });

  it("renderReminderTemplate подставляет все переменные", () => {
    const text = renderReminderTemplate(DEFAULT_TEMPLATE_UPCOMING, {
      client: "Ахмед",
      product: "iPhone 15",
      amount: "12 500",
      date: "25.12.2026",
      remaining: "50 000",
      company: "ГораСчёт Магазин",
    });
    expect(text).toContain("Ассаляму алейкум, Ахмед!");
    expect(text).toContain("25.12.2026");
    expect(text).toContain("iPhone 15");
    expect(text).toContain("12 500 ₽");
    expect(text).toContain("50 000 ₽");
    expect(text).toContain("ГораСчёт Магазин");
    expect(text).not.toMatch(/\{(client|product|amount|date|remaining|company)\}/);
  });

  it("buildWhatsAppUrl нормализует российские номера (8..., +7..., 9...)", () => {
    expect(buildWhatsAppUrl("8 (928) 123-45-67", "Привет!")).toBe(
      "https://wa.me/79281234567?text=%D0%9F%D1%80%D0%B8%D0%B2%D0%B5%D1%82!"
    );
    expect(buildWhatsAppUrl("9281234567", "Салам")).toBe(
      "https://wa.me/79281234567?text=%D0%A1%D0%B0%D0%BB%D0%B0%D0%BC"
    );
    expect(buildWhatsAppUrl("+7 928 123-45-67", "OK")).toBe(
      "https://wa.me/79281234567?text=OK"
    );
    expect(buildWhatsAppUrl("", "Тест")).toBe("https://wa.me/?text=%D0%A2%D0%B5%D1%81%D1%82");
  });

  it("buildTelegramPhoneUrl и buildTelegramShareUrl формируют корректные ссылки", () => {
    expect(buildTelegramPhoneUrl("8 (928) 555-00-11", "Напоминание")).toBe(
      "https://t.me/+79285550011?text=%D0%9D%D0%B0%D0%BF%D0%BE%D0%BC%D0%B8%D0%BD%D0%B0%D0%BD%D0%B8%D0%B5"
    );
    expect(buildTelegramPhoneUrl("", "Текст")).toBe(buildTelegramShareUrl("Текст"));
    expect(buildTelegramShareUrl("Салам")).toBe(
      "https://t.me/share/url?url=&text=%D0%A1%D0%B0%D0%BB%D0%B0%D0%BC"
    );
  });

  it("classifyPaymentReminder корректно классифицирует UPCOMING, DUE_TODAY, GENTLE_OVERDUE и null по Москве", () => {
    // 2026-12-18 22:30 UTC = 2026-12-19 01:30 MSK!
    const nowMsk = new Date("2026-12-18T22:30:00Z");
    expect(mskDateString(nowMsk)).toBe("2026-12-19");

    // За 3 дня: 2026-12-22
    expect(classifyPaymentReminder("2026-12-22", nowMsk, 3, true)).toBe("UPCOMING");
    // За 2 дня — не совпадает с точным daysBefore=3
    expect(classifyPaymentReminder("2026-12-21", nowMsk, 3, true)).toBeNull();
    // В день платежа (2026-12-19)
    expect(classifyPaymentReminder("2026-12-19", nowMsk, 3, true)).toBe("DUE_TODAY");
    expect(classifyPaymentReminder("2026-12-19", nowMsk, 3, false)).toBeNull();
    // Просроченный (2026-12-18)
    expect(classifyPaymentReminder("2026-12-18", nowMsk, 3, true)).toBe("GENTLE_OVERDUE");
  });

  it("classifyPaymentWindow показывает платежи на ближайшие 7 дней + сегодня + просроченные", () => {
    const now = new Date("2026-12-19T09:00:00Z"); // 12:00 MSK
    expect(classifyPaymentWindow("2026-12-15", now, 7)).toBe("GENTLE_OVERDUE");
    expect(classifyPaymentWindow("2026-12-19", now, 7)).toBe("DUE_TODAY");
    expect(classifyPaymentWindow("2026-12-20", now, 7)).toBe("UPCOMING");
    expect(classifyPaymentWindow("2026-12-26", now, 7)).toBe("UPCOMING");
    expect(classifyPaymentWindow("2026-12-27", now, 7)).toBeNull();
  });

  it("buildAutoReminderDedupeKey детерминированный и защищает от дублей в один день", () => {
    const k1 = buildAutoReminderDedupeKey("pay_123", "UPCOMING", "2026-12-19");
    const k2 = buildAutoReminderDedupeKey("pay_123", "UPCOMING", "2026-12-19");
    const k3 = buildAutoReminderDedupeKey("pay_123", "DUE_TODAY", "2026-12-19");
    expect(k1).toBe("pay_123:UPCOMING:2026-12-19");
    expect(k1).toBe(k2);
    expect(k1).not.toBe(k3);
  });

  it("clampReminderDaysBefore, formatRubPlain, getClientDisplayName и pickReminderTemplate работают предсказуемо", () => {
    expect(clampReminderDaysBefore(undefined)).toBe(3);
    expect(clampReminderDaysBefore(0)).toBe(1);
    expect(clampReminderDaysBefore(15)).toBe(7);
    expect(clampReminderDaysBefore(5)).toBe(5);

    expect(formatRubPlain(1250000)).toMatch(/12\s500/);
    expect(getClientDisplayName("Исмаилов Ахмед Русланович")).toBe("Ахмед Русланович");
    expect(getClientDisplayName("Муса")).toBe("Муса");

    expect(pickReminderTemplate({ reminderTemplateUpcoming: "Свой шаблон" }, "UPCOMING")).toBe("Свой шаблон");
    expect(pickReminderTemplate({ reminderTemplateUpcoming: "   " }, "UPCOMING")).toBe(DEFAULT_TEMPLATE_UPCOMING);
    expect(pickReminderTemplate({}, "DUE_TODAY")).toBe(DEFAULT_TEMPLATE_DUE_TODAY);
    expect(pickReminderTemplate({}, "GENTLE_OVERDUE")).toBe(DEFAULT_TEMPLATE_GENTLE_OVERDUE);
  });
});
