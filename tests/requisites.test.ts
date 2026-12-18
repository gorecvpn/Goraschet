import { describe, it, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import {
  DEFAULT_CONTRACT_CITY,
  formatRequisitesLines,
  hasBasicRequisites,
  isValidInnChecksum,
  ogrnLabel,
  parseAndValidateRequisites,
} from "../src/lib/requisitesPure";
import { matchBlacklist } from "../src/lib/antifraudPure";
import { generateMurabahaContractPdf } from "../src/lib/contractPdf";

describe("requisitesPure: валидация реквизитов ИП / ООО", () => {
  it("город договора по умолчанию — Грозный", () => {
    expect(DEFAULT_CONTRACT_CITY).toBe("Грозный");
  });

  it("принимает корректные реквизиты ИП (12-значный ИНН, 15-значный ОГРНИП)", () => {
    const res = parseAndValidateRequisites({
      legalName: "  ИП Исмаилов Исмаил Исмаилович  ",
      inn: "2014-0000-0012",
      ogrn: "320200000000001",
      legalAddress: "364000, г. Грозный, пр-т В.В. Путина, д. 1",
      bankName: "ПАО Сбербанк",
      bik: "040702615",
      checkingAccount: "40802 81000 00000 00001",
      corrAccount: "30101810907020000615",
      signerTitle: "Индивидуальный предприниматель",
      signerName: "Исмаилов И.И.",
      contractCity: "Грозный",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.legalName).toBe("ИП Исмаилов Исмаил Исмаилович");
    expect(res.data.inn).toBe("201400000012");
    expect(res.data.ogrn).toBe("320200000000001");
    expect(res.data.checkingAccount).toBe("40802810000000000001");
    expect(ogrnLabel(res.data.ogrn, res.data.inn)).toBe("ОГРНИП");
    expect(hasBasicRequisites(res.data)).toBe(true);
  });

  it("принимает корректные реквизиты ООО (10-значный ИНН, КПП 9 цифр, ОГРН 13 цифр)", () => {
    const res = parseAndValidateRequisites({
      legalName: "ООО «ГораСчёт»",
      inn: "7707083893",
      kpp: "201401001",
      ogrn: "1027700132195",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(ogrnLabel(res.data.ogrn, res.data.inn)).toBe("ОГРН");
    expect(res.data.kpp).toBe("201401001");
  });

  it("допускает пустые реквизиты (постепенное заполнение)", () => {
    const res = parseAndValidateRequisites({});
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.inn).toBeNull();
    expect(hasBasicRequisites(res.data)).toBe(false);
  });

  it("отклоняет неверный формат ИНН, КПП, ОГРН, БИК и счетов", () => {
    expect(parseAndValidateRequisites({ inn: "123456789" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ inn: "12345678901" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ kpp: "12345678" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ ogrn: "123456789012" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ bik: "04070261" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ checkingAccount: "40802810" }).ok).toBe(false);
    expect(parseAndValidateRequisites({ corrAccount: "3010181090" }).ok).toBe(false);
  });

  it("проверяет контрольную сумму ИНН и форматирует сводку", () => {
    expect(isValidInnChecksum("7707083893")).toBe(true); // Сбербанк (10 цифр)
    expect(isValidInnChecksum("7707083894")).toBe(false);
    expect(isValidInnChecksum("500100732259")).toBe(true); // Валидный 12-значный ИНН
    expect(isValidInnChecksum("500100732250")).toBe(false);

    const lines = formatRequisitesLines({
      legalName: "ООО «ГораСчёт»",
      inn: "7707083893",
      kpp: "201401001",
      ogrn: "1027700132195",
      legalAddress: "г. Грозный",
    });
    expect(lines.some((l) => l.includes("ИНН 7707083893"))).toBe(true);
    expect(lines.some((l) => l.includes("ОГРН 1027700132195"))).toBe(true);
  });

  it("антифрод находит совпадение по ИНН компании", () => {
    const res = matchBlacklist(
      [
        {
          type: "INN",
          normalizedValue: "201400000012",
          rawValue: "201400000012",
          reason: "Недобросовестный продавец",
          active: true,
        },
      ],
      { inn: "2014-0000-0012" },
    );
    expect(res.blocked).toBe(true);
    expect(res.entry?.type).toBe("INN");
  });
});

describe("contractPdf: генерация кириллического PDF договора Мурабаха", () => {
  it("генерирует валидный многостраничный PDF (Договор + График + Акт) с кириллицей", async () => {
    const schedule = Array.from({ length: 6 }, (_, i) => ({
      index: i + 1,
      dueDate: new Date(Date.UTC(2026, i + 1, 15)),
      amount: 1500000, // 15 000 руб.
      paidAmount: i === 0 ? 1500000 : 0,
      paidAt: i === 0 ? new Date(Date.UTC(2026, 1, 14)) : null,
    }));

    const bytes = await generateMurabahaContractPdf({
      contractNumber: "Д-105",
      startDate: new Date(Date.UTC(2026, 0, 15)),
      firstDueDate: new Date(Date.UTC(2026, 1, 15)),
      productName: "Смартфон Apple iPhone 16 Pro 256GB",
      productDetails: "Цвет Титан, IMEI 359000112233445",
      items: [{ name: "Apple iPhone 16 Pro 256GB", quantity: 1, price: 11000000 }],
      price: 9500000,
      markup: 1500000,
      total: 11000000,
      downPayment: 2000000,
      termMonths: 6,
      org: {
        name: "Магазин Электроники",
        legalName: "ИП Исмаилов Исмаил Исмаилович",
        inn: "201400000012",
        ogrn: "320200000000001",
        legalAddress: "364000, Чеченская Республика, г. Грозный, пр-т В.В. Путина, д. 1",
        bankName: "ПАО Сбербанк",
        bik: "040702615",
        checkingAccount: "40802810000000000001",
        corrAccount: "30101810907020000615",
        signerTitle: "Индивидуальный предприниматель",
        signerName: "Исмаилов Исмаил Исмаилович",
        contractCity: "Грозный",
        phone: "79280001122",
        email: "shop@goraschet.ru",
      },
      client: {
        fullName: "Ахмадов Руслан Магомедович",
        phone: "79287778899",
        passport: "9615 123456",
        passportIssued: "УФМС России по Чеченской Республике в г. Грозный",
        address: "г. Грозный, ул. А.А. Кадырова, д. 10, кв. 5",
      },
      guarantors: [
        { fullName: "Ахмадов Муса Магомедович", phone: "79281112233", relation: "брат" },
      ],
      schedule,
    });

    expect(bytes).toBeInstanceOf(Uint8Array);
    expect(bytes.byteLength).toBeGreaterThan(5000);

    const header = new TextDecoder().decode(bytes.slice(0, 5));
    expect(header).toBe("%PDF-");

    const loaded = await PDFDocument.load(bytes);
    // Минимум 3 страницы: Договор + Приложение 1 (График) + Приложение 2 (Акт)
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(3);
  });

  it("корректно генерирует PDF при минимальных реквизитах и длинном графике (24 месяца)", async () => {
    const schedule = Array.from({ length: 24 }, (_, i) => ({
      index: i + 1,
      dueDate: new Date(Date.UTC(2026, i, 10)),
      amount: 500000,
      paidAmount: 0,
      paidAt: null,
    }));

    const bytes = await generateMurabahaContractPdf({
      contractNumber: "Д-200",
      startDate: new Date(Date.UTC(2026, 0, 10)),
      firstDueDate: new Date(Date.UTC(2026, 1, 10)),
      productName: "Холодильник LG",
      price: 10000000,
      markup: 2000000,
      total: 12000000,
      downPayment: 0,
      termMonths: 24,
      org: { name: "Бытовая техника" },
      client: { fullName: "Тестовый Покупатель", phone: "79280000000" },
      guarantors: [],
      schedule,
    });

    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("%PDF-");
    expect(bytes.byteLength).toBeGreaterThan(5000);
    const loaded = await PDFDocument.load(bytes);
    expect(loaded.getPageCount()).toBeGreaterThanOrEqual(3);
  });
});
