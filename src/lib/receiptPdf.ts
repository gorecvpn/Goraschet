import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, rgb, type PDFFont } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { APP_TZ } from "./dates";
import { formatPhone } from "./normalize";

export interface PaymentReceiptPdfData {
  receiptNumber: string;
  orgName: string;
  orgPhone?: string | null;
  amount: number; // копейки
  contractNumberLabel: string;
  contractStartDateLabel?: string;
  clientName: string;
  clientPhone?: string | null;
  productName: string;
  paymentKindLabel: string;
  /** Дата оплаты (хранится как полночь UTC). */
  paymentDate: Date;
  /** Момент записи оплаты — из него берётся время по Москве. */
  createdAt?: Date | null;
  cashboxName: string;
  receiverName: string;
  remainingAmount: number; // копейки
  note?: string | null;
  generatedAt?: Date;
}

const COLOR_BRAND = rgb(20 / 255, 143 / 255, 71 / 255); // #148f47
const COLOR_BRAND_DARK = rgb(13 / 255, 33 / 255, 24 / 255); // #0d2118
const COLOR_MUTED = rgb(100 / 255, 116 / 255, 139 / 255);
const COLOR_BORDER = rgb(203 / 255, 213 / 255, 225 / 255);
const COLOR_SOFT = rgb(233 / 255, 251 / 255, 241 / 255);

// Формат A5 (квитанция), портрет
const PAGE_W = 419.53;
const PAGE_H = 595.28;
const MARGIN = 32;
const CONTENT_W = PAGE_W - MARGIN * 2;

let cachedFonts: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;

async function loadFonts(): Promise<{ regular: Uint8Array; bold: Uint8Array }> {
  if (!cachedFonts) {
    const dir = path.join(process.cwd(), "public", "fonts");
    cachedFonts = Promise.all([
      readFile(path.join(dir, "DejaVuSans.ttf")),
      readFile(path.join(dir, "DejaVuSans-Bold.ttf")),
    ]).then(([r, b]) => ({ regular: new Uint8Array(r), bold: new Uint8Array(b) }));
  }
  return cachedFonts;
}

function sanitize(text: string | null | undefined): string {
  return (text ?? "").replace(/[\r\n\t]+/g, " ").replace(/\u00A0/g, " ").trim();
}

export function fmtReceiptRub(kopecks: number): string {
  const rub = kopecks / 100;
  const formatted = rub.toLocaleString("ru-RU", {
    minimumFractionDigits: kopecks % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return formatted.replace(/\u00A0/g, " ") + " ₽";
}

function fmtDateOnly(d: Date): string {
  return d.toISOString().slice(0, 10).split("-").reverse().join(".");
}

function fmtMoscowTime(d: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: APP_TZ,
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

function fmtMoscowDateTime(d: Date): string {
  return new Intl.DateTimeFormat("ru-RU", {
    timeZone: APP_TZ,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })
    .format(d)
    .replace(",", "");
}

function moscowDateKey(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Дата оплаты + время приёма по Москве (если оплата записана в тот же день). */
export function formatReceiptPaymentDateTime(paymentDate: Date, createdAt?: Date | null): string {
  const date = fmtDateOnly(paymentDate);
  if (!createdAt) return date;
  if (moscowDateKey(createdAt) !== paymentDate.toISOString().slice(0, 10)) return date;
  return date + " " + fmtMoscowTime(createdAt);
}

function fit(text: string, font: PDFFont, size: number, maxWidth: number): string {
  if (font.widthOfTextAtSize(text, size) <= maxWidth) return text;
  let out = text;
  while (out.length > 1 && font.widthOfTextAtSize(out + "…", size) > maxWidth) out = out.slice(0, -1);
  return out + "…";
}

export function receiptShortId(id: string): string {
  return id.slice(-8).toUpperCase();
}

export function receiptPdfFileName(id: string): string {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, "").slice(-8) || "oplata";
  return "kvitanciya-" + safe + ".pdf";
}

export async function generatePaymentReceiptPdf(data: PaymentReceiptPdfData): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });
  doc.setTitle("Квитанция об оплате № " + data.receiptNumber);
  doc.setAuthor("ГораСчёт");
  doc.setCreator("ГораСчёт");

  const page = doc.addPage([PAGE_W, PAGE_H]);

  // Шапка
  const headerH = 74;
  page.drawRectangle({ x: 0, y: PAGE_H - headerH, width: PAGE_W, height: headerH, color: COLOR_BRAND });
  const orgName = sanitize(data.orgName) || "ГораСчёт";
  page.drawText(fit(orgName, bold, 17, CONTENT_W), {
    x: MARGIN,
    y: PAGE_H - 34,
    size: 17,
    font: bold,
    color: rgb(1, 1, 1),
  });
  const sub = "ГораСчёт · Рассрочка без процентов и штрафов" + (data.orgPhone ? " · " + formatPhone(data.orgPhone) : "");
  page.drawText(fit(sanitize(sub), reg, 8.5, CONTENT_W), {
    x: MARGIN,
    y: PAGE_H - 52,
    size: 8.5,
    font: reg,
    color: rgb(0.9, 1, 0.94),
  });

  let y = PAGE_H - headerH - 34;
  const title = "КВИТАНЦИЯ ОБ ОПЛАТЕ";
  page.drawText(title, {
    x: (PAGE_W - bold.widthOfTextAtSize(title, 15)) / 2,
    y,
    size: 15,
    font: bold,
    color: COLOR_BRAND_DARK,
  });
  y -= 16;
  const num = "№ " + data.receiptNumber;
  page.drawText(num, {
    x: (PAGE_W - reg.widthOfTextAtSize(num, 9.5)) / 2,
    y,
    size: 9.5,
    font: reg,
    color: COLOR_MUTED,
  });

  // Сумма
  y -= 22;
  const boxH = 58;
  page.drawRectangle({
    x: MARGIN,
    y: y - boxH,
    width: CONTENT_W,
    height: boxH,
    color: COLOR_SOFT,
    borderColor: COLOR_BRAND,
    borderWidth: 0.8,
  });
  const lbl = "Сумма оплаты";
  page.drawText(lbl, {
    x: (PAGE_W - reg.widthOfTextAtSize(lbl, 9)) / 2,
    y: y - 18,
    size: 9,
    font: reg,
    color: COLOR_MUTED,
  });
  const amount = fmtReceiptRub(data.amount);
  page.drawText(amount, {
    x: (PAGE_W - bold.widthOfTextAtSize(amount, 24)) / 2,
    y: y - 46,
    size: 24,
    font: bold,
    color: COLOR_BRAND,
  });
  y -= boxH + 24;

  const contract =
    data.contractNumberLabel + (data.contractStartDateLabel ? " от " + data.contractStartDateLabel : "");
  const rows: [string, string][] = [
    ["Дата и время оплаты", formatReceiptPaymentDateTime(data.paymentDate, data.createdAt)],
    ["Покупатель", sanitize(data.clientName) || "—"],
    ["Телефон покупателя", data.clientPhone ? formatPhone(data.clientPhone) : "—"],
    ["Договор", sanitize(contract)],
    ["Товар", sanitize(data.productName) || "—"],
    ["Вид платежа", sanitize(data.paymentKindLabel)],
    ["Касса / способ оплаты", sanitize(data.cashboxName) || "—"],
    ["Принял", sanitize(data.receiverName) || "—"],
    ["Остаток по договору", fmtReceiptRub(data.remainingAmount)],
  ];
  if (data.note && sanitize(data.note)) rows.push(["Примечание", sanitize(data.note)]);

  const labelW = 140;
  for (const [k, v] of rows) {
    page.drawText(k, { x: MARGIN, y, size: 9.5, font: reg, color: COLOR_MUTED });
    const isBold = k === "Остаток по договору";
    const f = isBold ? bold : reg;
    const val = fit(v, f, 10, CONTENT_W - labelW);
    page.drawText(val, {
      x: MARGIN + CONTENT_W - f.widthOfTextAtSize(val, 10),
      y,
      size: 10,
      font: f,
      color: COLOR_BRAND_DARK,
    });
    y -= 8;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: MARGIN + CONTENT_W, y },
      thickness: 0.5,
      color: COLOR_BORDER,
    });
    y -= 16;
  }

  // Подписи
  y -= 18;
  const sigW = (CONTENT_W - 30) / 2;
  page.drawLine({ start: { x: MARGIN, y }, end: { x: MARGIN + sigW, y }, thickness: 0.6, color: COLOR_MUTED });
  page.drawLine({
    start: { x: MARGIN + sigW + 30, y },
    end: { x: MARGIN + CONTENT_W, y },
    thickness: 0.6,
    color: COLOR_MUTED,
  });
  page.drawText("Подпись продавца", { x: MARGIN, y: y - 12, size: 8, font: reg, color: COLOR_MUTED });
  page.drawText("Подпись покупателя", { x: MARGIN + sigW + 30, y: y - 12, size: 8, font: reg, color: COLOR_MUTED });

  // Подвал
  const note = "Сделка Мурабаха: без процентов и штрафов";
  page.drawText(note, {
    x: (PAGE_W - bold.widthOfTextAtSize(note, 9)) / 2,
    y: 44,
    size: 9,
    font: bold,
    color: COLOR_BRAND,
  });
  const gen = "Сформировано " + fmtMoscowDateTime(data.generatedAt ?? new Date()) + " (МСК) · goraschet.ru";
  page.drawText(gen, {
    x: (PAGE_W - reg.widthOfTextAtSize(gen, 7.5)) / 2,
    y: 30,
    size: 7.5,
    font: reg,
    color: COLOR_MUTED,
  });

  return doc.save();
}
