import ExcelJS from "exceljs";
import { sanitizeBackup } from "./backup";

/** Допустимые форматы бэкапа. */
export const BACKUP_FORMATS = ["JSON", "EXCEL", "1C"] as const;
export type BackupFormat = (typeof BACKUP_FORMATS)[number];
export const BACKUP_FORMAT_LABELS: Record<BackupFormat, string> = { JSON: "JSON", EXCEL: "Excel", "1C": "1С" };

/** "JSON,excel, 1с" -> ["JSON","EXCEL","1C"]; пусто/мусор -> ["JSON"]. */
export function parseBackupFormats(input: unknown): BackupFormat[] {
  const raw = Array.isArray(input) ? input.map(String) : String(input ?? "").split(",");
  const set = new Set<BackupFormat>();
  for (const r of raw) {
    let v = r.trim().toUpperCase().replace("С", "C");
    if (v === "XLSX") v = "EXCEL";
    if (v === "XML") v = "1C";
    if ((BACKUP_FORMATS as readonly string[]).includes(v)) set.add(v as BackupFormat);
  }
  const out = BACKUP_FORMATS.filter((f) => set.has(f));
  return out.length ? out : ["JSON"];
}

/** Строгая проверка: массив кодов, минимум 1. null — ошибка. */
export function validateBackupFormats(input: unknown): BackupFormat[] | null {
  if (!Array.isArray(input) || input.length === 0) return null;
  const out = new Set<BackupFormat>();
  for (const v of input) {
    if (typeof v !== "string" || !(BACKUP_FORMATS as readonly string[]).includes(v)) return null;
    out.add(v as BackupFormat);
  }
  return BACKUP_FORMATS.filter((f) => out.has(f));
}

type Row = Record<string, unknown>;
type Snap = Record<string, unknown>;
const arr = (s: Snap, k: string): Row[] => (Array.isArray(s[k]) ? (s[k] as Row[]) : []);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v));
const rub = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.round(v) / 100 : null);
const toDate = (v: unknown): Date | null => {
  if (v instanceof Date) return v;
  if (typeof v === "string" && v) { const d = new Date(v); return Number.isNaN(d.getTime()) ? null : d; }
  return null;
};
const mskDate = (d: Date | null, withTime = false): string =>
  d ? new Intl.DateTimeFormat("ru-RU", { timeZone: "Europe/Moscow", year: "numeric", month: "2-digit", day: "2-digit", ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) }).format(d) : "";
const isoDay = (d: Date | null): string => (d ? new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Moscow" }).format(d) : "");

/** Защита от formula injection в Excel. */
export function safeCell(v: unknown): unknown {
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(v)) return "'" + v;
  return v;
}

const STATUS: Record<string, string> = { ACTIVE: "Активен", CLOSED: "Закрыт", CANCELLED: "Отменён" };
const PAY_KIND: Record<string, string> = { DOWN_PAYMENT: "Первый взнос", REGULAR: "Платёж", EARLY_PAYOFF: "Досрочное погашение", MIGRATED: "Перенос" };
const TX: Record<string, string> = { PAYMENT: "Платёж клиента", EXPENSE: "Расход", TRANSFER_IN: "Перевод (приход)", TRANSFER_OUT: "Перевод (расход)", DEPOSIT: "Внесение", WITHDRAWAL: "Изъятие", PURCHASE: "Закупка", INVESTOR_IN: "Вложение инвестора", INVESTOR_OUT: "Выплата инвестору" };
const INCOME_TX = new Set(["PAYMENT", "TRANSFER_IN", "DEPOSIT", "INVESTOR_IN"]);

function prep(snapshot: unknown) {
  const s = sanitizeBackup(snapshot) as Snap;
  const org = (s.organization as Row | null) ?? {};
  const clients = arr(s, "clients"), contracts = arr(s, "contracts"), payments = arr(s, "payments");
  const cashboxes = arr(s, "cashboxes"), txs = arr(s, "cashTransactions"), investors = arr(s, "investors"), products = arr(s, "products");
  const clientName = new Map(clients.map((c) => [str(c.id), str(c.fullName)]));
  const contractNo = new Map(contracts.map((c) => [str(c.id), str(c.number)]));
  const cashName = new Map(cashboxes.map((c) => [str(c.id), str(c.name)]));
  const exportedAt = toDate(s.exportedAt) ?? new Date();
  return { org, clients, contracts, payments, cashboxes, txs, investors, products, clientName, contractNo, cashName, exportedAt, expenses: txs.filter((t) => t.type === "EXPENSE") };
}

function balances(cashboxes: Row[], txs: Row[]) {
  const b = new Map<string, number>(cashboxes.map((c) => [str(c.id), 0]));
  for (const t of txs) {
    const id = str(t.cashboxId), a = typeof t.amount === "number" ? t.amount : 0;
    b.set(id, (b.get(id) ?? 0) + (INCOME_TX.has(str(t.type)) ? a : -a));
  }
  return b;
}

/** Многостраничная книга Excel с данными компании (без секретов). */
export async function buildOrgBackupExcelBuffer(snapshot: unknown): Promise<Buffer> {
  const d = prep(snapshot);
  const wb = new ExcelJS.Workbook();
  wb.creator = "ГораСчёт";
  wb.created = d.exportedAt;
  const sheet = (name: string, cols: { header: string; width: number; money?: boolean }[], rows: unknown[][]) => {
    const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c.header, width: c.width }));
    const h = ws.getRow(1);
    h.font = { bold: true };
    h.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE8F5EC" } };
    h.alignment = { vertical: "middle", wrapText: true };
    for (const r of rows) ws.addRow(r.map(safeCell));
    cols.forEach((c, i) => { if (c.money) ws.getColumn(i + 1).numFmt = "#,##0.00"; });
  };
  const bal = balances(d.cashboxes, d.txs);
  sheet("Сводка", [{ header: "Показатель", width: 32 }, { header: "Значение", width: 40 }], [
    ["Компания", str(d.org.name)], ["Код компании", str(d.org.code)], ["Дата выгрузки (МСК)", mskDate(d.exportedAt, true)],
    ["Клиентов", d.clients.length], ["Договоров", d.contracts.length], ["Платежей", d.payments.length], ["Касс", d.cashboxes.length],
    ["Инвесторов", d.investors.length], ["Товаров", d.products.length], ["Расходов", d.expenses.length],
  ]);
  sheet("Клиенты", [{ header: "ФИО", width: 32 }, { header: "Телефон", width: 18 }, { header: "Телефон 2", width: 18 }, { header: "Адрес", width: 36 }, { header: "Место работы", width: 24 }, { header: "Договоров", width: 11 }, { header: "Заметки", width: 40 }, { header: "Добавлен", width: 12 }],
    d.clients.map((c) => [str(c.fullName), str(c.phone), str(c.phone2), str(c.address), str(c.workplace), d.contracts.filter((k) => k.clientId === c.id).length, str(c.notes), mskDate(toDate(c.createdAt))]));
  sheet("Договоры", [{ header: "Номер", width: 9 }, { header: "Клиент", width: 30 }, { header: "Дата", width: 12 }, { header: "Товар", width: 30 }, { header: "Цена закупки", width: 14, money: true }, { header: "Наценка", width: 13, money: true }, { header: "Сумма", width: 14, money: true }, { header: "Первый взнос", width: 14, money: true }, { header: "Срок, мес.", width: 10 }, { header: "Статус", width: 11 }],
    d.contracts.map((c) => [c.number, d.clientName.get(str(c.clientId)) ?? "", mskDate(toDate(c.startDate)), str(c.productName), rub(c.purchasePrice), rub(c.markup), rub(c.total), rub(c.downPayment), c.termMonths, STATUS[str(c.status)] ?? str(c.status)]));
  const payRows: unknown[][] = [];
  for (const c of d.contracts) {
    const sch = Array.isArray(c.schedule) ? (c.schedule as Row[]) : [];
    for (const it of sch) {
      const amt = Number(it.amount) || 0, paid = Number(it.paidAmount) || 0;
      payRows.push([c.number, (Number(it.index) || 0) + 1, mskDate(toDate(it.dueDate)), rub(amt), rub(paid), paid >= amt ? "Оплачен" : paid > 0 ? "Частично" : "Не оплачен", mskDate(toDate(it.paidAt))]);
    }
  }
  sheet("Платежи", [{ header: "Договор", width: 9 }, { header: "№ платежа", width: 10 }, { header: "Дата по графику", width: 15 }, { header: "Сумма", width: 13, money: true }, { header: "Оплачено", width: 13, money: true }, { header: "Статус", width: 12 }, { header: "Дата оплаты", width: 13 }], payRows);
  sheet("Поступления", [{ header: "Дата", width: 12 }, { header: "Договор", width: 9 }, { header: "Клиент", width: 30 }, { header: "Вид", width: 20 }, { header: "Сумма", width: 13, money: true }, { header: "Касса", width: 20 }, { header: "Комментарий", width: 36 }],
    d.payments.map((p) => { const ct = d.contracts.find((c) => c.id === p.contractId); return [mskDate(toDate(p.date)), d.contractNo.get(str(p.contractId)) ?? "", ct ? d.clientName.get(str(ct.clientId)) ?? "" : "", PAY_KIND[str(p.kind)] ?? str(p.kind), rub(p.amount), d.cashName.get(str(p.cashboxId)) ?? "", str(p.note)]; }));
  sheet("Кассы", [{ header: "Название", width: 28 }, { header: "Состояние", width: 12 }, { header: "Баланс", width: 15, money: true }, { header: "Валюта", width: 8 }],
    d.cashboxes.map((c) => [str(c.name), c.archived ? "Архив" : "Активна", rub(bal.get(str(c.id)) ?? 0), "RUB"]));
  sheet("Операции касс", [{ header: "Дата", width: 12 }, { header: "Касса", width: 22 }, { header: "Тип", width: 22 }, { header: "Сумма", width: 14, money: true }, { header: "Категория", width: 20 }, { header: "Комментарий", width: 40 }],
    d.txs.map((t) => [mskDate(toDate(t.date)), d.cashName.get(str(t.cashboxId)) ?? "", TX[str(t.type)] ?? str(t.type), rub(t.amount), str(t.category), str(t.note)]));
  sheet("Инвесторы", [{ header: "Имя", width: 28 }, { header: "Телефон", width: 18 }, { header: "Доля прибыли, %", width: 15 }, { header: "Статус", width: 12 }, { header: "Заметки", width: 40 }],
    d.investors.map((i) => [str(i.name), str(i.phone), (Number(i.profitShareBp) || 0) / 100, i.archived ? "Архив" : i.paused ? "Пауза" : "Активен", str(i.notes)]));
  sheet("Товары", [{ header: "Название", width: 30 }, { header: "Артикул", width: 14 }, { header: "Закупочная", width: 14, money: true }, { header: "Розничная", width: 14, money: true }, { header: "Остаток", width: 10 }, { header: "Активен", width: 9 }],
    d.products.map((p) => [str(p.name), str(p.sku), rub(p.purchasePrice), rub(p.price), p.stock ?? "", p.active === false ? "Нет" : "Да"]));
  sheet("Расходы", [{ header: "Дата", width: 12 }, { header: "Категория", width: 22 }, { header: "Сумма", width: 14, money: true }, { header: "Касса", width: 22 }, { header: "Комментарий", width: 40 }],
    d.expenses.map((t) => [mskDate(toDate(t.date)), str(t.category), rub(t.amount), d.cashName.get(str(t.cashboxId)) ?? "", str(t.note)]));
  const ab = await wb.xlsx.writeBuffer();
  return Buffer.from(ab as ArrayBuffer);
}

export function xmlEscape(v: unknown): string {
  return str(v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
const money = (v: unknown) => (typeof v === "number" ? (Math.round(v) / 100).toFixed(2) : "0.00");

/** XML для обмена с 1С:Предприятие (CommerceML 2.05, КоммерческаяИнформация). Без секретов. */
export function buildOrgBackup1cBuffer(snapshot: unknown): Buffer {
  const d = prep(snapshot);
  const e = xmlEscape;
  const L: string[] = [];
  const t = (tag: string, v: unknown) => "<" + tag + ">" + e(v) + "</" + tag + ">";
  const phone = (v: unknown) => (v ? "<Контакт>" + t("Тип", "Телефон") + t("Значение", v) + "</Контакт>" : "");
  L.push('<?xml version="1.0" encoding="UTF-8"?>');
  L.push('<КоммерческаяИнформация ВерсияСхемы="2.05" ДатаФормирования="' + e(d.exportedAt.toISOString().slice(0, 19)) + '" Источник="ГораСчёт">');
  L.push("<Владелец>" + t("Ид", d.org.id) + t("Наименование", d.org.name) + t("Код", d.org.code) + t("Телефон", d.org.phone) + "</Владелец>");
  L.push("<Контрагенты>");
  for (const c of d.clients) L.push("<Контрагент>" + t("Ид", c.id) + t("Наименование", c.fullName) + t("ПолноеНаименование", c.fullName) + t("Роль", "Покупатель") + "<Контакты>" + phone(c.phone) + phone(c.phone2) + "</Контакты>" + (c.address ? "<АдресРегистрации>" + t("Представление", c.address) + "</АдресРегистрации>" : "") + t("Комментарий", c.notes) + "</Контрагент>");
  for (const i of d.investors) L.push("<Контрагент>" + t("Ид", i.id) + t("Наименование", i.name) + t("Роль", "Инвестор") + "<Контакты>" + phone(i.phone) + "</Контакты>" + t("ДоляПрибыли", ((Number(i.profitShareBp) || 0) / 100).toFixed(2)) + t("Комментарий", i.notes) + "</Контрагент>");
  L.push("</Контрагенты>");
  L.push("<Договоры>");
  for (const c of d.contracts) L.push("<Договор>" + t("Ид", c.id) + t("Номер", c.number) + t("Дата", isoDay(toDate(c.startDate))) + t("ИдКонтрагента", c.clientId) + t("Контрагент", d.clientName.get(str(c.clientId))) + t("ВидДоговора", "Рассрочка") + t("Товар", c.productName) + t("Валюта", "RUB") + t("ЦенаЗакупки", money(c.purchasePrice)) + t("Наценка", money(c.markup)) + t("Сумма", money(c.total)) + t("ПервыйВзнос", money(c.downPayment)) + t("СрокМесяцев", c.termMonths) + t("Статус", STATUS[str(c.status)] ?? c.status) + "</Договор>");
  L.push("</Договоры>");
  L.push("<Документы>");
  for (const p of d.payments) L.push("<Документ>" + t("Ид", p.id) + t("ХозОперация", "Поступление оплаты") + t("Дата", isoDay(toDate(p.date))) + t("Номер", "П-" + str(p.id).slice(-8)) + t("Валюта", "RUB") + t("Сумма", money(p.amount)) + t("НомерДоговора", d.contractNo.get(str(p.contractId))) + t("Касса", d.cashName.get(str(p.cashboxId))) + t("Комментарий", p.note) + "</Документ>");
  for (const x of d.txs) L.push("<Документ>" + t("Ид", x.id) + t("ХозОперация", INCOME_TX.has(str(x.type)) ? "Приходный кассовый ордер" : "Расходный кассовый ордер") + t("ВидОперации", TX[str(x.type)] ?? x.type) + t("Дата", isoDay(toDate(x.date))) + t("Номер", "К-" + str(x.id).slice(-8)) + t("Валюта", "RUB") + t("Сумма", money(x.amount)) + t("Касса", d.cashName.get(str(x.cashboxId))) + t("Категория", x.category) + t("Комментарий", x.note) + "</Документ>");
  L.push("</Документы>");
  L.push("<Каталог>" + t("Ид", "goraschet-catalog") + t("Наименование", "Товары") + "<Номенклатура>");
  for (const p of d.products) L.push("<Товар>" + t("Ид", p.id) + t("Артикул", p.sku) + t("Наименование", p.name) + t("БазоваяЕдиница", "шт") + t("ЦенаЗакупки", money(p.purchasePrice)) + t("Цена", money(p.price)) + t("Количество", p.stock ?? "") + "</Товар>");
  L.push("</Номенклатура></Каталог>");
  L.push("</КоммерческаяИнформация>");
  return Buffer.from(L.join("\n"), "utf8");
}
