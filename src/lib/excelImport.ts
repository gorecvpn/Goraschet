import ExcelJS from "exceljs";
import { normalizePhone } from "./normalize";
import { parseRub } from "./money";
import { parseDate, toISODate } from "./dates";

export const IMPORT_COLUMNS = [
  "ФИО клиента",
  "Телефон",
  "Паспорт",
  "Адрес",
  "Товар",
  "Цена товара",
  "Наценка",
  "Первый взнос",
  "Срок, мес.",
  "Дата договора",
  "Уже оплачено",
  "Заметки",
] as const;

export const MAX_IMPORT_ROWS = 2000;

export interface ParsedImportRow {
  rowNumber: number;
  fullName: string;
  phone: string;
  passport: string | null;
  address: string | null;
  productName: string;
  /** копейки */
  price: number;
  /** копейки */
  markup: number;
  /** копейки */
  downPayment: number;
  termMonths: number;
  /** YYYY-MM-DD */
  startDate: string;
  /** копейки */
  alreadyPaid: number;
  notes: string | null;
}

export interface ImportRowError {
  rowNumber: number;
  message: string;
}

export interface ImportParseResult {
  rows: ParsedImportRow[];
  errors: ImportRowError[];
}

/** Генерирует готовый шаблон .xlsx для импорта клиентов и действующих договоров с оплатами. */
export async function buildImportTemplateBuffer(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "ГораСчёт";
  wb.created = new Date();

  const ws = wb.addWorksheet("Импорт");
  ws.columns = [
    { header: IMPORT_COLUMNS[0], key: "fullName", width: 28 },
    { header: IMPORT_COLUMNS[1], key: "phone", width: 18 },
    { header: IMPORT_COLUMNS[2], key: "passport", width: 16 },
    { header: IMPORT_COLUMNS[3], key: "address", width: 32 },
    { header: IMPORT_COLUMNS[4], key: "productName", width: 24 },
    { header: IMPORT_COLUMNS[5], key: "price", width: 15 },
    { header: IMPORT_COLUMNS[6], key: "markup", width: 14 },
    { header: IMPORT_COLUMNS[7], key: "downPayment", width: 15 },
    { header: IMPORT_COLUMNS[8], key: "termMonths", width: 12 },
    { header: IMPORT_COLUMNS[9], key: "startDate", width: 15 },
    { header: IMPORT_COLUMNS[10], key: "alreadyPaid", width: 15 },
    { header: IMPORT_COLUMNS[11], key: "notes", width: 26 },
  ];

  const headerRow = ws.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FFFFFFFF" } };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FF148F47" },
  };
  headerRow.alignment = { vertical: "middle", horizontal: "left" };
  headerRow.height = 24;

  ws.addRow({
    fullName: "Исмаилов Мухаммад Алиевич",
    phone: "+7 928 123-45-67",
    passport: "9615 123456",
    address: "г. Грозный, пр. Путина, д. 10",
    productName: "Смартфон 256 ГБ",
    price: 60000,
    markup: 12000,
    downPayment: 12000,
    termMonths: 6,
    startDate: "2026-10-01",
    alreadyPaid: 32000,
    notes: "Пример строки (удалите перед импортом)",
  });

  ws.views = [{ state: "frozen", ySplit: 1 }];

  const arr = await wb.xlsx.writeBuffer();
  return Buffer.from(arr);
}

type CanonicalKey =
  | "fullName"
  | "phone"
  | "passport"
  | "address"
  | "productName"
  | "price"
  | "markup"
  | "downPayment"
  | "termMonths"
  | "startDate"
  | "alreadyPaid"
  | "notes";

function mapHeader(raw: string): CanonicalKey | null {
  const h = raw.trim().toLowerCase().replace(/\s+/g, " ");
  if (h === "фио клиента" || h === "фио" || h === "клиент") return "fullName";
  if (h === "телефон" || h === "тел" || h === "номер телефона") return "phone";
  if (h === "паспорт" || h === "серия и номер паспорта") return "passport";
  if (h === "адрес" || h === "адрес проживания") return "address";
  if (h === "товар" || h === "наименование товара" || h === "продукт") return "productName";
  if (h === "цена товара" || h === "цена") return "price";
  if (h === "наценка" || h === "наценка, руб." || h === "наценка руб") return "markup";
  if (h === "первый взнос" || h === "первоначальный взнос" || h === "взнос") return "downPayment";
  if (h === "срок, мес." || h === "срок (мес.)" || h === "срок" || h === "срок мес") return "termMonths";
  if (h === "дата договора" || h === "дата" || h === "дата оформления") return "startDate";
  if (h === "уже оплачено" || h === "оплачено" || h === "оплачено ранее") return "alreadyPaid";
  if (h === "заметки" || h === "комментарий" || h === "примечание") return "notes";
  return null;
}

function parseFlexibleDate(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    return toISODate(raw);
  }
  const s = String(raw ?? "").trim();
  if (!s) throw new Error("не указана дата договора");
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return toISODate(parseDate(s));
  }
  const ru = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(s);
  if (ru) {
    const iso = `${ru[3]}-${ru[2].padStart(2, "0")}-${ru[1].padStart(2, "0")}`;
    return toISODate(parseDate(iso));
  }
  throw new Error(`неверная дата договора «${s}» (ожидается ГГГГ-ММ-ДД или ДД.ММ.ГГГГ)`);
}

function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const firstLine = clean.split(/\r?\n/, 1)[0] ?? "";
  const semiCount = (firstLine.match(/;/g) ?? []).length;
  const commaCount = (firstLine.match(/,/g) ?? []).length;
  const sep = semiCount >= commaCount ? ";" : ",";

  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      // ignore CR
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function cellToValue(val: ExcelJS.CellValue): unknown {
  if (val == null) return "";
  if (val instanceof Date) return val;
  if (typeof val === "object") {
    if ("result" in val && val.result != null) return val.result;
    if ("text" in val && typeof val.text === "string") return val.text;
    if ("richText" in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text).join("");
    }
    return "";
  }
  return val;
}

function validateAndBuildRows(rawRows: Array<{ rowNumber: number; cells: unknown[] }>): ImportParseResult {
  const rows: ParsedImportRow[] = [];
  const errors: ImportRowError[] = [];

  if (rawRows.length === 0) {
    return { rows, errors: [{ rowNumber: 1, message: "Файл пустой" }] };
  }

  const headerRow = rawRows[0];
  const colMap = new Map<CanonicalKey, number>();
  headerRow.cells.forEach((cell, idx) => {
    const key = mapHeader(String(cell ?? ""));
    if (key && !colMap.has(key)) colMap.set(key, idx);
  });

  const requiredCols: Array<[CanonicalKey, string]> = [
    ["fullName", "ФИО клиента"],
    ["phone", "Телефон"],
    ["productName", "Товар"],
    ["price", "Цена товара"],
    ["termMonths", "Срок, мес."],
    ["startDate", "Дата договора"],
  ];
  const missing = requiredCols.filter(([k]) => !colMap.has(k)).map(([, label]) => label);
  if (missing.length > 0) {
    return {
      rows,
      errors: [
        {
          rowNumber: 1,
          message: `Не найдены обязательные колонки: ${missing.join(", ")}. Скачайте шаблон .xlsx.`,
        },
      ],
    };
  }

  const dataRows = rawRows.slice(1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    return {
      rows,
      errors: [
        {
          rowNumber: 1,
          message: `Слишком много строк (${dataRows.length}). Максимум за один импорт — ${MAX_IMPORT_ROWS}.`,
        },
      ],
    };
  }

  for (const r of dataRows) {
    const get = (k: CanonicalKey): unknown => {
      const idx = colMap.get(k);
      return idx !== undefined ? r.cells[idx] : "";
    };
    const str = (k: CanonicalKey) => String(get(k) ?? "").trim();

    // Пропускаем полностью пустые строки
    const nonEmpty = r.cells.some((c) => String(c ?? "").trim() !== "");
    if (!nonEmpty) continue;

    const rowErrors: string[] = [];

    const fullName = str("fullName");
    if (fullName.length < 2) rowErrors.push("не указано ФИО клиента");

    const phoneRaw = str("phone");
    const phone = normalizePhone(phoneRaw);
    if (!phone || phone.length < 10 || phone.length > 15) {
      rowErrors.push(`некорректный телефон «${phoneRaw || "пусто"}»`);
    }

    const productName = str("productName");
    if (!productName) rowErrors.push("не указан товар");

    let price = 0;
    try {
      price = parseRub(str("price"));
      if (price <= 0) rowErrors.push("цена товара должна быть больше 0");
    } catch {
      rowErrors.push(`неверная цена товара «${str("price")}»`);
    }

    let markup = 0;
    try {
      markup = parseRub(str("markup") || "0");
      if (markup < 0) rowErrors.push("наценка не может быть отрицательной");
    } catch {
      rowErrors.push(`неверная наценка «${str("markup")}»`);
    }

    let downPayment = 0;
    try {
      downPayment = parseRub(str("downPayment") || "0");
      if (downPayment < 0) rowErrors.push("первый взнос не может быть отрицательным");
    } catch {
      rowErrors.push(`неверный первый взнос «${str("downPayment")}»`);
    }

    const termRaw = str("termMonths");
    const termMonths = Number.parseInt(termRaw, 10);
    if (!Number.isInteger(termMonths) || termMonths < 1 || termMonths > 120) {
      rowErrors.push(`срок должен быть целым числом от 1 до 120 мес. (указано «${termRaw}»)`);
    }

    let startDate = "";
    try {
      startDate = parseFlexibleDate(get("startDate"));
    } catch (e) {
      rowErrors.push(e instanceof Error ? e.message : "неверная дата договора");
    }

    let alreadyPaid = 0;
    try {
      alreadyPaid = parseRub(str("alreadyPaid") || "0");
      if (alreadyPaid < 0) rowErrors.push("поле «Уже оплачено» не может быть отрицательным");
    } catch {
      rowErrors.push(`неверная сумма «Уже оплачено»: «${str("alreadyPaid")}»`);
    }

    const total = price + markup;
    if (price > 0 && downPayment > price) {
      rowErrors.push("первый взнос не может превышать цену товара");
    }
    if (total > 0 && alreadyPaid > total) {
      rowErrors.push("сумма «Уже оплачено» превышает итоговую сумму договора (цена + наценка)");
    }

    if (rowErrors.length > 0) {
      errors.push({ rowNumber: r.rowNumber, message: rowErrors.join("; ") });
      continue;
    }

    rows.push({
      rowNumber: r.rowNumber,
      fullName,
      phone,
      passport: str("passport") || null,
      address: str("address") || null,
      productName,
      price,
      markup,
      downPayment,
      termMonths,
      startDate,
      alreadyPaid,
      notes: str("notes") || null,
    });
  }

  return { rows, errors };
}

/** Парсит загруженный .xlsx или .csv файл и валидирует каждую строку. */
export async function parseImportBuffer(
  buf: Buffer | Uint8Array,
  filename: string
): Promise<ImportParseResult> {
  const lower = filename.toLowerCase();
  const buffer = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);

  if (lower.endsWith(".csv") || lower.endsWith(".txt")) {
    const text = buffer.toString("utf8");
    const parsed = parseCsvRows(text);
    const rawRows = parsed.map((cells, idx) => ({ rowNumber: idx + 1, cells }));
    return validateAndBuildRows(rawRows);
  }

  if (lower.endsWith(".xlsx")) {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buffer as unknown as Parameters<typeof wb.xlsx.load>[0]);
    const ws = wb.worksheets[0];
    if (!ws) {
      return { rows: [], errors: [{ rowNumber: 1, message: "В книге Excel нет листов" }] };
    }
    const rawRows: Array<{ rowNumber: number; cells: unknown[] }> = [];
    ws.eachRow({ includeEmpty: false }, (row, rowNumber) => {
      const cells: unknown[] = [];
      const colCount = Math.max(row.cellCount, IMPORT_COLUMNS.length);
      for (let c = 1; c <= colCount; c++) {
        cells.push(cellToValue(row.getCell(c).value));
      }
      rawRows.push({ rowNumber, cells });
    });
    return validateAndBuildRows(rawRows);
  }

  return {
    rows: [],
    errors: [{ rowNumber: 1, message: "Поддерживаются только файлы .xlsx и .csv" }],
  };
}
