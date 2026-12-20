import { describe, it, expect } from "vitest";
import { vi } from "vitest";
vi.mock("../src/lib/db", () => ({ prisma: {} }));
import { isOrgBackupDue, sanitizeBackup, sanitizeTelegramError } from "../src/lib/backup";
import { parseBackupFormats, validateBackupFormats, buildOrgBackupExcelBuffer, buildOrgBackup1cBuffer, safeCell } from "../src/lib/backupFormats";
import ExcelJS from "exceljs";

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

describe("расписание EVERY_6H / EVERY_12H", () => {
  const now = msk("2026-12-22T15:00:00");
  it("без прошлой отправки — сразу", () => {
    expect(isOrgBackupDue({ ...base, backupTelegramSchedule: "EVERY_6H" }, now)).toBe(true);
    expect(isOrgBackupDue({ ...base, backupTelegramSchedule: "EVERY_12H" }, now)).toBe(true);
  });
  it("6 ч: через 5:59 — да, через 5:30 — нет", () => {
    const s = { ...base, backupTelegramSchedule: "EVERY_6H" };
    expect(isOrgBackupDue({ ...s, lastTelegramBackupAt: msk("2026-12-22T09:01:00") }, now)).toBe(true);
    expect(isOrgBackupDue({ ...s, lastTelegramBackupAt: msk("2026-12-22T09:30:00") }, now)).toBe(false);
  });
  it("12 ч: через 12 ч — да, через 11 ч — нет", () => {
    const s = { ...base, backupTelegramSchedule: "EVERY_12H" };
    expect(isOrgBackupDue({ ...s, lastTelegramBackupAt: msk("2026-12-22T03:00:00") }, now)).toBe(true);
    expect(isOrgBackupDue({ ...s, lastTelegramBackupAt: msk("2026-12-22T04:00:00") }, now)).toBe(false);
  });
  it("выключено — нет", () => {
    expect(isOrgBackupDue({ ...base, backupTelegramEnabled: false, backupTelegramSchedule: "EVERY_6H" }, now)).toBe(false);
  });
});

const SECRET = "123456:SECRET_TOKEN_abcdefghijklmnopqrstuvwxyz";
const snap = {
  exportedAt: "2026-12-20T19:00:00.000Z",
  organization: { id: "o1", name: "Тест & <Ко>", code: "TST", reminderTelegramToken: SECRET, backupTelegramBotToken: SECRET },
  users: [{ id: "u1", name: "Владелец", passwordHash: "$2b$10$HASHHASH", totpSecret: "TOTPSECRET" }],
  clients: [{ id: "c1", fullName: "=HYPERLINK(\"x\")", phone: "+79990001122", notes: "\"цитата\" 'да' <b>", createdAt: "2026-12-01T00:00:00Z" }],
  contracts: [{ id: "k1", number: 7, clientId: "c1", productName: "Телефон", purchasePrice: 1000000, markup: 200000, total: 1200000, downPayment: 0, termMonths: 6, status: "ACTIVE", startDate: "2026-12-01T00:00:00Z", schedule: [{ index: 0, dueDate: "2027-01-01T00:00:00Z", amount: 200000, paidAmount: 0, paidAt: null }] }],
  payments: [{ id: "p1", contractId: "k1", amount: 200000, kind: "REGULAR", date: "2026-12-05T00:00:00Z", cashboxId: "cb1" }],
  cashboxes: [{ id: "cb1", name: "Основная" }],
  cashTransactions: [{ id: "t1", cashboxId: "cb1", type: "EXPENSE", amount: 5000, date: "2026-12-06T00:00:00Z", category: "Аренда", note: "@cmd" }],
  investors: [{ id: "i1", name: "Инвестор", profitShareBp: 5000, publicToken: "PUBTOKEN" }],
  products: [{ id: "pr1", name: "Товар", sku: "A1", purchasePrice: 100, price: 200, stock: 3 }],
};

describe("форматы бэкапа", () => {
  it("parseBackupFormats", () => {
    expect(parseBackupFormats("")).toEqual(["JSON"]);
    expect(parseBackupFormats(null)).toEqual(["JSON"]);
    expect(parseBackupFormats("1C, excel,JSON,мусор")).toEqual(["JSON", "EXCEL", "1C"]);
    expect(parseBackupFormats("EXCEL,1С")).toEqual(["EXCEL", "1C"]);
    expect(validateBackupFormats([])).toBeNull();
    expect(validateBackupFormats(["PDF"])).toBeNull();
    expect(validateBackupFormats(["1C", "JSON"])).toEqual(["JSON", "1C"]);
    expect(safeCell("=1+1")).toBe("'=1+1");
    expect(safeCell(-5)).toBe(-5);
  });
  it("Excel: валидный xlsx, листы, без секретов, защита формул", async () => {
    const buf = await buildOrgBackupExcelBuffer(snap);
    expect(buf.subarray(0, 2).toString()).toBe("PK");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const names = wb.worksheets.map((w) => w.name);
    for (const n of ["Сводка", "Клиенты", "Договоры", "Платежи", "Кассы", "Операции касс", "Инвесторы", "Товары", "Расходы"]) expect(names).toContain(n);
    expect(wb.getWorksheet("Клиенты")!.getCell("A2").value).toBe("'=HYPERLINK(\"x\")");
    let all = "";
    wb.eachSheet((ws) => ws.eachRow((r) => { all += JSON.stringify(r.values); }));
    for (const s of [SECRET, "HASHHASH", "TOTPSECRET"]) expect(all).not.toContain(s);
  });
  it("Excel: договоры, платежи, поступления и операции касс с номером договора, клиентом и кассой", async () => {
    const s2 = {
      ...snap,
      organization: { ...snap.organization, contractPrefix: "Г-" },
      users: [{ id: "u1", name: "Менеджер Али" }],
      clients: [{ id: "c1", fullName: "Иванов Иван", phone: "+79990001122" }],
      contracts: [{ id: "k1", number: 7, clientId: "c1", managerId: "u1", investorId: "i1", productName: "Телефон", price: 1000000, purchasePrice: 0, markup: 200000, total: 1200000, downPayment: 200000, termMonths: 2, status: "ACTIVE", notes: "срочно", startDate: "2026-10-01T00:00:00Z", firstDueDate: "2026-11-01T00:00:00Z",
        guarantors: [{ fullName: "Петров П.", phone: "+79995556677" }],
        schedule: [{ index: 0, dueDate: "2026-11-01T00:00:00Z", amount: 500000, paidAmount: 500000, paidAt: "2026-11-01T00:00:00Z" }, { index: 1, dueDate: "2026-12-01T00:00:00Z", amount: 500000, paidAmount: 0, paidAt: null }] }],
      payments: [{ id: "p0", contractId: "k1", amount: 200000, kind: "DOWN_PAYMENT", date: "2026-10-01T00:00:00Z", cashboxId: "cb1" }, { id: "p1", contractId: "k1", amount: 500000, kind: "REGULAR", date: "2026-11-01T00:00:00Z", cashboxId: "cb1", note: "наличные" }],
      cashTransactions: [{ id: "t1", cashboxId: "cb1", type: "PAYMENT", amount: 500000, date: "2026-11-01T00:00:00Z", paymentId: "p1" }],
    };
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load((await buildOrgBackupExcelBuffer(s2)) as unknown as ArrayBuffer);
    const rowOf = (n: string, i: number) => (wb.getWorksheet(n)!.getRow(i).values as unknown[]).slice(1);
    expect(rowOf("Договоры", 1)).toEqual(["Номер договора", "Клиент (ФИО)", "Телефон клиента", "Дата договора", "Первый платёж", "Товар", "Цена товара", "Цена закупки", "Наценка", "Итого по договору", "Первый взнос", "Срок, мес.", "Ежемесячный платёж", "Оплачено", "Остаток долга", "Просрочено", "Статус", "Поручитель", "Менеджер", "Инвестор", "Заметки"]);
    expect(rowOf("Договоры", 2)).toEqual(["Г-7", "Иванов Иван", "'+79990001122", "01.10.2026", "01.11.2026", "Телефон", 10000, 0, 2000, 12000, 2000, 2, 5000, 7000, 5000, 5000, "Активен", "Петров П. (+79995556677)", "Менеджер Али", "Инвестор", "срочно"]);
    expect(rowOf("Платежи", 2)).toEqual(["Г-7", "Иванов Иван", "'+79990001122", "Телефон", 1, "01.11.2026", 5000, 5000, 0, "Оплачен", "01.11.2026", "Основная"]);
    expect(rowOf("Платежи", 3).slice(0, 10)).toEqual(["Г-7", "Иванов Иван", "'+79990001122", "Телефон", 2, "01.12.2026", 5000, 0, 5000, "Не оплачен"]);
    expect(rowOf("Поступления", 3)).toEqual(["01.11.2026", "Г-7", "Иванов Иван", "'+79990001122", "Телефон", "Платёж", 5000, "Основная", "наличные"]);
    expect(rowOf("Операции касс", 2).slice(0, 6)).toEqual(["01.11.2026", "Основная", "Платёж клиента", "Г-7", "Иванов Иван", 5000]);
  });
  it("1С: XML, экранирование, без секретов", () => {
    const xml = buildOrgBackup1cBuffer(snap).toString("utf8");
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain("<КоммерческаяИнформация ВерсияСхемы=\"2.05\"");
    for (const tag of ["Контрагенты", "Договоры", "Документы", "Номенклатура"]) expect(xml).toContain("</" + tag + ">");
    expect(xml).toContain("Тест &amp; &lt;Ко&gt;");
    expect(xml).toContain("&quot;цитата&quot; &apos;да&apos; &lt;b&gt;");
    expect(xml).toContain("<Сумма>12000.00</Сумма>");
    for (const s of [SECRET, "HASHHASH", "TOTPSECRET", "PUBTOKEN"]) expect(xml).not.toContain(s);
  });
});
