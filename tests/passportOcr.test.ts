import { describe, it, expect } from "vitest";
import { parseRussianPassportText } from "../src/lib/passportOcr";

describe("parseRussianPassportText", () => {
  it("парсит структурированный текст паспорта РФ", () => {
    const raw = [
      "РОССИЙСКАЯ ФЕДЕРАЦИЯ",
      "Фамилия: ИСМАИЛОВ",
      "Имя: МУХАММАД",
      "Отчество: АЛИЕВИЧ",
      "Дата рождения: 14.05.1992",
      "Паспорт: 96 15 482910",
      "Место жительства: г. Грозный, пр. Путина, д. 12, кв. 4",
    ].join("\n");

    const parsed = parseRussianPassportText(raw);
    expect(parsed.fullName).toBe("Исмаилов Мухаммад Алиевич");
    expect(parsed.passport).toBe("9615 482910");
    expect(parsed.birthDate).toBe("1992-05-14");
    expect(parsed.address).toContain("Грозный");
  });

  it("парсит машиночитаемую зону (MRZ) внутреннего паспорта РФ", () => {
    const raw = [
      "PNRUSIVANOV<<IVAN<PETROVI3<<<<<<<<<<<<<<<<<<<",
      "4511234561RUS8807234M<<<<<<<2<<<<<<<<<<<<<<0",
    ].join("\n");

    const parsed = parseRussianPassportText(raw);
    expect(parsed.fullName).toBe("Иванов Иван Петрович");
    expect(parsed.passport).toBe("4512 123456");
    expect(parsed.birthDate).toBe("1988-07-23");
  });

  it("не путает телефон с серией и номером паспорта и возвращает null на пустом вводе", () => {
    expect(parseRussianPassportText("")).toEqual({
      fullName: null,
      passport: null,
      birthDate: null,
      address: null,
    });
    const phoneOnly = parseRussianPassportText("Телефон: +7 928 1234567");
    expect(phoneOnly.passport).toBeNull();
  });
});
