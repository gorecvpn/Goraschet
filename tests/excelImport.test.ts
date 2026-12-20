import { describe, it, expect } from "vitest";
import { buildImportTemplateBuffer, parseImportBuffer } from "../src/lib/excelImport";

describe("excelImport", () => {
  it("генерирует шаблон .xlsx и успешно парсит его обратно", async () => {
    const buf = await buildImportTemplateBuffer();
    expect(buf.length).toBeGreaterThan(2000);

    const parsed = await parseImportBuffer(buf, "goraschet-import-template.xlsx");
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].fullName).toBe("Исмаилов Мухаммад Алиевич");
    expect(parsed.rows[0].phone).toBe("79281234567");
    expect(parsed.rows[0].price).toBe(6000000);
    expect(parsed.rows[0].markup).toBe(1200000);
    expect(parsed.rows[0].downPayment).toBe(1200000);
    expect(parsed.rows[0].termMonths).toBe(6);
    expect(parsed.rows[0].startDate).toBe("2026-10-01");
    expect(parsed.rows[0].alreadyPaid).toBe(3200000);
  });

  it("парсит CSV с разделителем ; и возвращает понятные ошибки валидации по номерам строк", async () => {
    const csv = [
      "ФИО клиента;Телефон;Паспорт;Адрес;Товар;Цена товара;Наценка;Первый взнос;Срок, мес.;Дата договора;Уже оплачено;Заметки",
      "Ахмадов Ислам;+7 928 555-44-33;9612 654321;г. Грозный;Ноутбук;50000;10000;5000;10;01.11.2026;15000;Ок",
      "А;123;;;Телефон;-100;0;0;0;bad-date;999999;",
    ].join("\n");

    const parsed = await parseImportBuffer(Buffer.from(csv, "utf8"), "clients.csv");
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.rows[0].fullName).toBe("Ахмадов Ислам");
    expect(parsed.rows[0].startDate).toBe("2026-11-01");
    expect(parsed.rows[0].alreadyPaid).toBe(1500000);

    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].rowNumber).toBe(3);
    expect(parsed.errors[0].message).toContain("ФИО");
    expect(parsed.errors[0].message).toContain("телефон");
    expect(parsed.errors[0].message).toContain("цена товара");
  });

  it("отклоняет переплату (Уже оплачено > Цена + Наценка)", async () => {
    const csv = [
      "ФИО клиента,Телефон,Товар,Цена товара,Наценка,Первый взнос,Срок,Дата договора,Уже оплачено",
      "Иванов Пётр,+79001112233,Велосипед,10000,2000,0,6,2026-12-01,15000",
    ].join("\n");
    const parsed = await parseImportBuffer(Buffer.from(csv, "utf8"), "overpay.csv");
    expect(parsed.rows).toHaveLength(0);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0].message).toContain("Уже оплачено");
  });
});
