import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { formatDate } from "./dates";
import { formatPhone } from "./normalize";
import { formatBp } from "./money";

const COLOR_BRAND = rgb(20 / 255, 143 / 255, 71 / 255); // #148f47
const COLOR_DARK = rgb(15 / 255, 23 / 255, 42 / 255); // #0f172a
const COLOR_MUTED = rgb(100 / 255, 116 / 255, 139 / 255); // #64748b
const COLOR_BORDER = rgb(203 / 255, 213 / 255, 225 / 255); // #cbd5e1
const COLOR_BG_SOFT = rgb(241 / 255, 248 / 255, 244 / 255);
const COLOR_BG_HEADER = rgb(248 / 255, 250 / 255, 252 / 255);

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 42;
const MARGIN_TOP = 44;
const MARGIN_BOTTOM = 48;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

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

function fmtRub(kopecks: number): string {
  const rub = kopecks / 100;
  const formatted = rub.toLocaleString("ru-RU", {
    minimumFractionDigits: kopecks % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return formatted.replace(/\u00A0/g, " ") + " руб.";
}

function truncateText(text: string, font: PDFFont, size: number, maxWidth: number): string {
  const clean = (text ?? "").replace(/\r?\n/g, " ").replace(/\u00A0/g, " ").trim();
  if (!clean) return "—";
  if (font.widthOfTextAtSize(clean, size) <= maxWidth) return clean;
  let out = clean;
  while (out.length > 1 && font.widthOfTextAtSize(out + "…", size) > maxWidth) {
    out = out.slice(0, -1);
  }
  return out + "…";
}

class PdfWriter {
  doc: PDFDocument;
  reg: PDFFont;
  bold: PDFFont;
  pages: PDFPage[] = [];
  page!: PDFPage;
  y = 0;

  constructor(doc: PDFDocument, reg: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.reg = reg;
    this.bold = bold;
    this.addPage();
  }

  addPage() {
    this.page = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.pages.push(this.page);
    this.y = A4_HEIGHT - MARGIN_TOP;
  }

  ensureSpace(height: number) {
    if (this.y - height < MARGIN_BOTTOM) {
      this.addPage();
    }
  }

  drawHeader(title: string, subtitle: string, orgName: string, dateLabel: string) {
    this.page.drawText("ГораСчёт", {
      x: MARGIN_X,
      y: this.y,
      size: 10,
      font: this.bold,
      color: COLOR_BRAND,
    });
    const orgWidth = this.reg.widthOfTextAtSize(orgName, 9);
    this.page.drawText(orgName, {
      x: A4_WIDTH - MARGIN_X - orgWidth,
      y: this.y,
      size: 9,
      font: this.reg,
      color: COLOR_MUTED,
    });
    this.y -= 20;

    this.page.drawText(title, {
      x: MARGIN_X,
      y: this.y,
      size: 14,
      font: this.bold,
      color: COLOR_DARK,
    });
    this.y -= 15;

    this.page.drawText(`${subtitle} · Сформировано: ${dateLabel}`, {
      x: MARGIN_X,
      y: this.y,
      size: 9,
      font: this.reg,
      color: COLOR_MUTED,
    });
    this.y -= 10;

    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y },
      end: { x: A4_WIDTH - MARGIN_X, y: this.y },
      thickness: 1.2,
      color: COLOR_BRAND,
    });
    this.y -= 16;
  }

  drawSummaryCards(items: Array<{ label: string; value: string }>) {
    const gap = 8;
    const cols = items.length;
    const w = (CONTENT_WIDTH - gap * (cols - 1)) / cols;
    const h = 40;
    this.ensureSpace(h + 10);

    items.forEach((it, idx) => {
      const x = MARGIN_X + idx * (w + gap);
      this.page.drawRectangle({
        x,
        y: this.y - h,
        width: w,
        height: h,
        color: COLOR_BG_SOFT,
        borderColor: COLOR_BORDER,
        borderWidth: 0.7,
      });
      this.page.drawText(truncateText(it.label, this.reg, 7.5, w - 12), {
        x: x + 6,
        y: this.y - 13,
        size: 7.5,
        font: this.reg,
        color: COLOR_MUTED,
      });
      this.page.drawText(truncateText(it.value, this.bold, 10, w - 12), {
        x: x + 6,
        y: this.y - 29,
        size: 10,
        font: this.bold,
        color: COLOR_DARK,
      });
    });

    this.y -= h + 14;
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(24);
    this.page.drawText(title, {
      x: MARGIN_X,
      y: this.y,
      size: 10.5,
      font: this.bold,
      color: COLOR_DARK,
    });
    this.y -= 14;
  }

  drawTable(
    headers: Array<{ label: string; width: number; align?: "left" | "right" }>,
    rows: string[][]
  ) {
    const rowH = 18;
    const drawHead = () => {
      this.ensureSpace(rowH + 6);
      this.page.drawRectangle({
        x: MARGIN_X,
        y: this.y - rowH,
        width: CONTENT_WIDTH,
        height: rowH,
        color: COLOR_BG_HEADER,
        borderColor: COLOR_BORDER,
        borderWidth: 0.6,
      });
      let cx = MARGIN_X;
      for (const h of headers) {
        const txt = truncateText(h.label, this.bold, 7.5, h.width - 8);
        const tw = this.bold.widthOfTextAtSize(txt, 7.5);
        const tx = h.align === "right" ? cx + h.width - 4 - tw : cx + 4;
        this.page.drawText(txt, {
          x: tx,
          y: this.y - 12,
          size: 7.5,
          font: this.bold,
          color: COLOR_DARK,
        });
        cx += h.width;
      }
      this.y -= rowH;
    };

    drawHead();

    if (rows.length === 0) {
      this.ensureSpace(rowH);
      this.page.drawText("Нет записей", {
        x: MARGIN_X + 4,
        y: this.y - 12,
        size: 8,
        font: this.reg,
        color: COLOR_MUTED,
      });
      this.y -= rowH + 8;
      return;
    }

    for (const r of rows) {
      if (this.y - rowH < MARGIN_BOTTOM) {
        this.addPage();
        drawHead();
      }
      this.page.drawLine({
        start: { x: MARGIN_X, y: this.y - rowH },
        end: { x: A4_WIDTH - MARGIN_X, y: this.y - rowH },
        thickness: 0.4,
        color: COLOR_BORDER,
      });
      let cx = MARGIN_X;
      headers.forEach((h, idx) => {
        const txt = truncateText(r[idx] ?? "—", this.reg, 7.5, h.width - 8);
        const tw = this.reg.widthOfTextAtSize(txt, 7.5);
        const tx = h.align === "right" ? cx + h.width - 4 - tw : cx + 4;
        this.page.drawText(txt, {
          x: tx,
          y: this.y - 12,
          size: 7.5,
          font: this.reg,
          color: COLOR_DARK,
        });
        cx += h.width;
      });
      this.y -= rowH;
    }
    this.y -= 12;
  }

  drawSignatures(leftTitle: string, leftName: string, rightTitle: string, rightName: string) {
    this.ensureSpace(70);
    this.y -= 8;
    const half = (CONTENT_WIDTH - 24) / 2;
    const rx = MARGIN_X + half + 24;

    this.page.drawText(leftTitle, { x: MARGIN_X, y: this.y, size: 8.5, font: this.bold, color: COLOR_DARK });
    this.page.drawText(rightTitle, { x: rx, y: this.y, size: 8.5, font: this.bold, color: COLOR_DARK });
    this.y -= 13;

    this.page.drawText(truncateText(leftName, this.reg, 8.5, half), { x: MARGIN_X, y: this.y, size: 8.5, font: this.reg, color: COLOR_MUTED });
    this.page.drawText(truncateText(rightName, this.reg, 8.5, half), { x: rx, y: this.y, size: 8.5, font: this.reg, color: COLOR_MUTED });
    this.y -= 26;

    this.page.drawLine({ start: { x: MARGIN_X, y: this.y }, end: { x: MARGIN_X + half, y: this.y }, thickness: 0.7, color: COLOR_DARK });
    this.page.drawLine({ start: { x: rx, y: this.y }, end: { x: rx + half, y: this.y }, thickness: 0.7, color: COLOR_DARK });
    this.y -= 10;

    this.page.drawText("подпись / дата", { x: MARGIN_X, y: this.y, size: 7, font: this.reg, color: COLOR_MUTED });
    this.page.drawText("подпись / дата", { x: rx, y: this.y, size: 7, font: this.reg, color: COLOR_MUTED });
  }

  finalizeFooters(note?: string) {
    const total = this.pages.length;
    this.pages.forEach((p, idx) => {
      if (note) {
        p.drawText(note, {
          x: MARGIN_X,
          y: 26,
          size: 7,
          font: this.reg,
          color: COLOR_MUTED,
        });
      }
      const label = `Стр. ${idx + 1} из ${total}`;
      const lw = this.reg.widthOfTextAtSize(label, 7.5);
      p.drawText(label, {
        x: A4_WIDTH - MARGIN_X - lw,
        y: 26,
        size: 7.5,
        font: this.reg,
        color: COLOR_MUTED,
      });
    });
  }
}

export interface ReconciliationContractRow {
  contractNumber: string;
  startDate: Date;
  productName: string;
  total: number;
  paid: number;
  remaining: number;
  statusLabel: string;
}

export interface ReconciliationPaymentRow {
  date: Date;
  contractNumber: string;
  kindLabel: string;
  amount: number;
  note?: string | null;
}

export interface ClientReconciliationPdfData {
  orgName: string;
  orgSigner?: string | null;
  clientFullName: string;
  clientPhone: string;
  clientPassport?: string | null;
  generatedAt: Date;
  totalCharged: number;
  totalPaid: number;
  totalRemaining: number;
  contracts: ReconciliationContractRow[];
  payments: ReconciliationPaymentRow[];
}

/** Генерирует печатный PDF «Акт сверки взаиморасчётов» для клиента. */
export async function generateClientReconciliationPdf(
  data: ClientReconciliationPdfData
): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });

  const w = new PdfWriter(doc, reg, bold);
  w.drawHeader(
    "АКТ СВЕРКИ ВЗАИМОРАСЧЁТОВ",
    `Клиент: ${data.clientFullName}`,
    data.orgName,
    formatDate(data.generatedAt)
  );

  // Client info line
  const clientInfo = [
    `Телефон: ${formatPhone(data.clientPhone)}`,
    data.clientPassport ? `Паспорт: ${data.clientPassport}` : null,
  ]
    .filter(Boolean)
    .join("   ·   ");
  w.page.drawText(clientInfo, {
    x: MARGIN_X,
    y: w.y,
    size: 8.5,
    font: reg,
    color: COLOR_DARK,
  });
  w.y -= 16;

  w.drawSummaryCards([
    { label: "Всего начислено", value: fmtRub(data.totalCharged) },
    { label: "Всего оплачено", value: fmtRub(data.totalPaid) },
    { label: "Остаток долга", value: fmtRub(data.totalRemaining) },
  ]);

  w.drawSectionTitle("1. Договоры рассрочки (Мурабаха)");
  w.drawTable(
    [
      { label: "№ договора", width: 66 },
      { label: "Дата", width: 58 },
      { label: "Товар", width: 138 },
      { label: "Сумма", width: 70, align: "right" },
      { label: "Оплачено", width: 70, align: "right" },
      { label: "Остаток", width: 68, align: "right" },
      { label: "Статус", width: CONTENT_WIDTH - 470 },
    ],
    data.contracts.map((c) => [
      c.contractNumber,
      formatDate(c.startDate),
      c.productName,
      fmtRub(c.total),
      fmtRub(c.paid),
      fmtRub(c.remaining),
      c.statusLabel,
    ])
  );

  w.drawSectionTitle("2. Фактические платежи");
  w.drawTable(
    [
      { label: "Дата", width: 62 },
      { label: "Договор", width: 72 },
      { label: "Вид платежа", width: 120 },
      { label: "Сумма", width: 82, align: "right" },
      { label: "Комментарий", width: CONTENT_WIDTH - 336 },
    ],
    data.payments.map((p) => [
      formatDate(p.date),
      p.contractNumber,
      p.kindLabel,
      fmtRub(p.amount),
      p.note ?? "—",
    ])
  );

  w.drawSignatures(
    "От компании (Продавец)",
    data.orgSigner ? `${data.orgName} / ${data.orgSigner}` : data.orgName,
    "Клиент (Покупатель)",
    data.clientFullName
  );

  w.finalizeFooters("ГораСчёт · Сделки Мурабаха (0% годовых, без пеней и штрафов)");
  return doc.save();
}

export interface InvestorReportContractRow {
  contractNumber: string;
  clientName: string;
  productName: string;
  capital: number;
  returned: number;
  inDeal: number;
  profit: number;
  statusLabel: string;
}

export interface InvestorReportTxRow {
  date: Date;
  typeLabel: string;
  cashboxName: string;
  amount: number;
  note?: string | null;
}

export interface InvestorMonthlyReportPdfData {
  orgName: string;
  orgSigner?: string | null;
  investorName: string;
  investorPhone?: string | null;
  profitShareBp: number;
  periodLabel: string;
  generatedAt: Date;
  investedTotal: number;
  returnedCapital: number;
  inDeals: number;
  accruedProfitTotal: number;
  accruedProfitPeriod: number;
  paidOutTotal: number;
  paidOutPeriod: number;
  payable: number;
  contracts: InvestorReportContractRow[];
  periodTxs: InvestorReportTxRow[];
}

/** Генерирует печатный PDF «Ежемесячный отчёт инвестору (Мурабаха)». */
export async function generateInvestorMonthlyReportPdf(
  data: InvestorMonthlyReportPdfData
): Promise<Uint8Array> {
  const fonts = await loadFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const reg = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });

  const w = new PdfWriter(doc, reg, bold);
  w.drawHeader(
    "ЕЖЕМЕСЯЧНЫЙ ОТЧЁТ ИНВЕСТОРУ (МУРАБАХА)",
    `Период: ${data.periodLabel}`,
    data.orgName,
    formatDate(data.generatedAt)
  );

  const invInfo = [
    `Инвестор: ${data.investorName}`,
    data.investorPhone ? `Тел.: ${formatPhone(data.investorPhone)}` : null,
    `Доля прибыли: ${formatBp(data.profitShareBp)}`,
  ]
    .filter(Boolean)
    .join("   ·   ");
  w.page.drawText(invInfo, {
    x: MARGIN_X,
    y: w.y,
    size: 8.5,
    font: reg,
    color: COLOR_DARK,
  });
  w.y -= 16;

  w.drawSummaryCards([
    { label: "Вложено всего", value: fmtRub(data.investedTotal) },
    { label: "Возврат капитала", value: fmtRub(data.returnedCapital) },
    { label: "Работает в договорах", value: fmtRub(data.inDeals) },
    { label: "Остаток к выводу", value: fmtRub(data.payable) },
  ]);

  w.drawSummaryCards([
    { label: "Доля наценки за период", value: fmtRub(data.accruedProfitPeriod) },
    { label: "Доля наценки всего", value: fmtRub(data.accruedProfitTotal) },
    { label: "Выплачено за период", value: fmtRub(data.paidOutPeriod) },
    { label: "Выплачено всего", value: fmtRub(data.paidOutTotal) },
  ]);

  w.drawSectionTitle("1. Договоры с участием инвестора");
  w.drawTable(
    [
      { label: "№ дог.", width: 52 },
      { label: "Клиент", width: 105 },
      { label: "Товар", width: 92 },
      { label: "Вложено", width: 64, align: "right" },
      { label: "Вернулось", width: 64, align: "right" },
      { label: "Прибыль", width: 64, align: "right" },
      { label: "Статус", width: CONTENT_WIDTH - 441 },
    ],
    data.contracts.map((c) => [
      c.contractNumber,
      c.clientName,
      c.productName,
      fmtRub(c.capital),
      fmtRub(c.returned),
      fmtRub(c.profit),
      c.statusLabel,
    ])
  );

  w.drawSectionTitle(`2. Операции за период (${data.periodLabel})`);
  w.drawTable(
    [
      { label: "Дата", width: 64 },
      { label: "Операция", width: 110 },
      { label: "Касса", width: 110 },
      { label: "Сумма", width: 84, align: "right" },
      { label: "Комментарий", width: CONTENT_WIDTH - 368 },
    ],
    data.periodTxs.map((t) => [
      formatDate(t.date),
      t.typeLabel,
      t.cashboxName,
      fmtRub(t.amount),
      t.note ?? "—",
    ])
  );

  w.drawSignatures(
    "От компании",
    data.orgSigner ? `${data.orgName} / ${data.orgSigner}` : data.orgName,
    "Инвестор",
    data.investorName
  );

  w.finalizeFooters("ГораСчёт · Партнёрство Мурабаха / Мудараба (0% годовых, распределение фактической прибыли)");
  return doc.save();
}
