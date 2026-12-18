import { readFile } from "fs/promises";
import path from "path";
import { PDFDocument, rgb, type PDFFont, type PDFPage } from "pdf-lib";
import fontkit from "@pdf-lib/fontkit";
import { formatDate } from "./dates";
import { formatPhone } from "./normalize";
import { DEFAULT_CONTRACT_CITY, ogrnLabel } from "./requisitesPure";

export interface MurabahaPdfItem {
  name: string;
  quantity: number;
  price: number; // копейки
}

export interface MurabahaPdfGuarantor {
  fullName: string;
  phone: string;
  relation?: string | null;
  passport?: string | null;
}

export interface MurabahaPdfScheduleItem {
  index: number;
  dueDate: Date;
  amount: number; // копейки
  paidAmount: number; // копейки
  paidAt?: Date | null;
}

export interface MurabahaPdfOrg {
  name: string;
  phone?: string | null;
  email?: string | null;
  legalName?: string | null;
  inn?: string | null;
  kpp?: string | null;
  ogrn?: string | null;
  legalAddress?: string | null;
  bankName?: string | null;
  bik?: string | null;
  checkingAccount?: string | null;
  corrAccount?: string | null;
  signerName?: string | null;
  signerTitle?: string | null;
  contractCity?: string | null;
}

export interface MurabahaPdfClient {
  fullName: string;
  phone: string;
  passport?: string | null;
  passportIssued?: string | null;
  birthDate?: Date | null;
  address?: string | null;
}

export interface MurabahaPdfData {
  contractNumber: string;
  startDate: Date;
  firstDueDate: Date;
  productName: string;
  productDetails?: string | null;
  items?: MurabahaPdfItem[];
  price: number;
  markup: number;
  total: number;
  downPayment: number;
  termMonths: number;
  intervalDays?: number | null;
  org: MurabahaPdfOrg;
  client: MurabahaPdfClient;
  guarantors: MurabahaPdfGuarantor[];
  schedule: MurabahaPdfScheduleItem[];
}

const COLOR_BRAND = rgb(17 / 255, 107 / 255, 53 / 255); // #116b35
const COLOR_DARK = rgb(15 / 255, 23 / 255, 42 / 255); // #0f172a
const COLOR_MUTED = rgb(100 / 255, 116 / 255, 139 / 255); // #64748b
const COLOR_BORDER = rgb(203 / 255, 213 / 255, 225 / 255); // #cbd5e1
const COLOR_BG_SOFT = rgb(241 / 255, 248 / 255, 244 / 255);
const COLOR_BG_HEADER = rgb(248 / 255, 250 / 255, 252 / 255);

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;
const MARGIN_X = 46;
const MARGIN_TOP = 48;
const MARGIN_BOTTOM = 52;
const CONTENT_WIDTH = A4_WIDTH - MARGIN_X * 2;

let cachedFontsPromise: Promise<{ regular: Uint8Array; bold: Uint8Array }> | null = null;

async function loadBundledFonts(): Promise<{ regular: Uint8Array; bold: Uint8Array }> {
  if (!cachedFontsPromise) {
    const fontsDir = path.join(process.cwd(), "public", "fonts");
    cachedFontsPromise = Promise.all([
      readFile(path.join(fontsDir, "DejaVuSans.ttf")),
      readFile(path.join(fontsDir, "DejaVuSans-Bold.ttf")),
    ]).then(([reg, bold]) => ({
      regular: new Uint8Array(reg),
      bold: new Uint8Array(bold),
    }));
  }
  return cachedFontsPromise;
}

function fmtRub(kopecks: number): string {
  const rub = kopecks / 100;
  const formatted = rub.toLocaleString("ru-RU", {
    minimumFractionDigits: kopecks % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return formatted.replace(/\u00A0/g, " ") + " руб.";
}

function sanitize(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\u00A0/g, " ").replace(/\t/g, "  ");
}

function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const clean = sanitize(text);
  const paragraphs = clean.split("\n");
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      lines.push("");
      continue;
    }
    const words = trimmed.split(/\s+/);
    let current = "";
    for (const word of words) {
      const candidate = current ? current + " " + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
      } else {
        if (current) lines.push(current);
        if (font.widthOfTextAtSize(word, size) > maxWidth) {
          let chunk = "";
          for (const ch of word) {
            if (font.widthOfTextAtSize(chunk + ch, size) <= maxWidth) {
              chunk += ch;
            } else {
              if (chunk) lines.push(chunk);
              chunk = ch;
            }
          }
          current = chunk;
        } else {
          current = word;
        }
      }
    }
    if (current) lines.push(current);
  }
  return lines;
}

class PdfWriter {
  doc: PDFDocument;
  regular: PDFFont;
  bold: PDFFont;
  page: PDFPage;
  y: number;
  pages: PDFPage[] = [];

  constructor(doc: PDFDocument, regular: PDFFont, bold: PDFFont) {
    this.doc = doc;
    this.regular = regular;
    this.bold = bold;
    this.page = this.addPage();
    this.y = A4_HEIGHT - MARGIN_TOP;
  }

  addPage(): PDFPage {
    const p = this.doc.addPage([A4_WIDTH, A4_HEIGHT]);
    this.pages.push(p);
    this.page = p;
    this.y = A4_HEIGHT - MARGIN_TOP;
    return p;
  }

  ensureSpace(neededHeight: number) {
    if (this.y - neededHeight < MARGIN_BOTTOM) {
      this.addPage();
    }
  }

  drawRule(color = COLOR_BORDER, thickness = 0.75) {
    this.page.drawLine({
      start: { x: MARGIN_X, y: this.y },
      end: { x: A4_WIDTH - MARGIN_X, y: this.y },
      thickness,
      color,
    });
    this.y -= 8;
  }

  drawCentered(text: string, opts?: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; gap?: number }) {
    const size = opts?.size ?? 12;
    const font = opts?.bold ? this.bold : this.regular;
    const color = opts?.color ?? COLOR_DARK;
    const lineH = size * 1.38;
    const lines = wrapText(text, font, size, CONTENT_WIDTH);
    this.ensureSpace(lines.length * lineH + (opts?.gap ?? 4));
    for (const line of lines) {
      if (line) {
        const w = font.widthOfTextAtSize(line, size);
        this.page.drawText(line, {
          x: MARGIN_X + (CONTENT_WIDTH - w) / 2,
          y: this.y - size,
          size,
          font,
          color,
        });
      }
      this.y -= lineH;
    }
    this.y -= opts?.gap ?? 4;
  }

  drawHeading(text: string) {
    const size = 10.5;
    this.ensureSpace(26);
    this.y -= 4;
    this.page.drawText(sanitize(text), {
      x: MARGIN_X,
      y: this.y - size,
      size,
      font: this.bold,
      color: COLOR_BRAND,
    });
    this.y -= size + 5;
    this.drawRule(COLOR_BORDER, 0.5);
  }

  drawParagraph(text: string, opts?: { size?: number; bold?: boolean; color?: ReturnType<typeof rgb>; indent?: number; gap?: number }) {
    const size = opts?.size ?? 9.2;
    const font = opts?.bold ? this.bold : this.regular;
    const color = opts?.color ?? COLOR_DARK;
    const indent = opts?.indent ?? 0;
    const lineH = size * 1.42;
    const lines = wrapText(text, font, size, CONTENT_WIDTH - indent);
    for (const line of lines) {
      this.ensureSpace(lineH);
      if (line) {
        this.page.drawText(line, {
          x: MARGIN_X + indent,
          y: this.y - size,
          size,
          font,
          color,
        });
      }
      this.y -= lineH;
    }
    this.y -= opts?.gap ?? 4;
  }

  drawKeyValueGrid(rows: [string, string][]) {
    const labelW = 185;
    const valW = CONTENT_WIDTH - labelW - 14;
    const size = 9;
    const lineH = size * 1.38;

    for (let i = 0; i < rows.length; i++) {
      const [label, val] = rows[i];
      const valLines = wrapText(val, this.bold, size, valW);
      const rowH = Math.max(1, valLines.length) * lineH + 7;
      this.ensureSpace(rowH);

      if (i % 2 === 0) {
        this.page.drawRectangle({
          x: MARGIN_X,
          y: this.y - rowH + 2,
          width: CONTENT_WIDTH,
          height: rowH,
          color: COLOR_BG_HEADER,
        });
      }
      this.page.drawText(sanitize(label), {
        x: MARGIN_X + 6,
        y: this.y - size - 2,
        size,
        font: this.regular,
        color: COLOR_MUTED,
      });
      let vy = this.y - size - 2;
      for (const vl of valLines) {
        this.page.drawText(vl, {
          x: MARGIN_X + labelW + 8,
          y: vy,
          size,
          font: this.bold,
          color: COLOR_DARK,
        });
        vy -= lineH;
      }
      this.y -= rowH;
    }
    this.y -= 6;
  }

  drawCallout(title: string, lines: string[]) {
    const size = 8.8;
    const lineH = size * 1.4;
    const wrapped: string[] = [];
    for (const l of lines) {
      wrapped.push(...wrapText(l, this.regular, size, CONTENT_WIDTH - 24));
    }
    const boxH = 22 + wrapped.length * lineH + 10;
    this.ensureSpace(boxH + 6);

    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - boxH,
      width: CONTENT_WIDTH,
      height: boxH,
      color: COLOR_BG_SOFT,
      borderColor: COLOR_BRAND,
      borderWidth: 0.75,
    });
    this.page.drawRectangle({
      x: MARGIN_X,
      y: this.y - boxH,
      width: 3.5,
      height: boxH,
      color: COLOR_BRAND,
    });

    this.page.drawText(sanitize(title), {
      x: MARGIN_X + 12,
      y: this.y - 15,
      size: 9.5,
      font: this.bold,
      color: COLOR_BRAND,
    });

    let ty = this.y - 29;
    for (const wl of wrapped) {
      this.page.drawText(wl, {
        x: MARGIN_X + 12,
        y: ty,
        size,
        font: this.regular,
        color: COLOR_DARK,
      });
      ty -= lineH;
    }
    this.y -= boxH + 8;
  }

  drawTwoColumnBlock(leftTitle: string, leftLines: string[], rightTitle: string, rightLines: string[], showSignatureLine = true) {
    const colGap = 18;
    const colW = (CONTENT_WIDTH - colGap) / 2;
    const size = 8.6;
    const lineH = size * 1.38;

    const lWrapped = leftLines.flatMap((l) => wrapText(l, this.regular, size, colW));
    const rWrapped = rightLines.flatMap((l) => wrapText(l, this.regular, size, colW));
    const maxLines = Math.max(lWrapped.length, rWrapped.length);
    const sigH = showSignatureLine ? 38 : 8;
    const totalH = 18 + maxLines * lineH + sigH;

    this.ensureSpace(totalH + 6);

    const leftX = MARGIN_X;
    const rightX = MARGIN_X + colW + colGap;

    this.page.drawText(sanitize(leftTitle), {
      x: leftX,
      y: this.y - 10,
      size: 9.5,
      font: this.bold,
      color: COLOR_BRAND,
    });
    this.page.drawText(sanitize(rightTitle), {
      x: rightX,
      y: this.y - 10,
      size: 9.5,
      font: this.bold,
      color: COLOR_BRAND,
    });

    let ly = this.y - 24;
    for (const line of lWrapped) {
      if (line) {
        this.page.drawText(line, { x: leftX, y: ly, size, font: this.regular, color: COLOR_DARK });
      }
      ly -= lineH;
    }

    let ry = this.y - 24;
    for (const line of rWrapped) {
      if (line) {
        this.page.drawText(line, { x: rightX, y: ry, size, font: this.regular, color: COLOR_DARK });
      }
      ry -= lineH;
    }

    this.y -= 24 + maxLines * lineH;

    if (showSignatureLine) {
      this.y -= 18;
      this.page.drawLine({
        start: { x: leftX, y: this.y },
        end: { x: leftX + colW - 10, y: this.y },
        thickness: 0.6,
        color: COLOR_DARK,
      });
      this.page.drawLine({
        start: { x: rightX, y: this.y },
        end: { x: rightX + colW - 10, y: this.y },
        thickness: 0.6,
        color: COLOR_DARK,
      });
      this.page.drawText("Подпись / М.П. (Продавец)", {
        x: leftX,
        y: this.y - 11,
        size: 7.5,
        font: this.regular,
        color: COLOR_MUTED,
      });
      this.page.drawText("Подпись (Покупатель)", {
        x: rightX,
        y: this.y - 11,
        size: 7.5,
        font: this.regular,
        color: COLOR_MUTED,
      });
      this.y -= 20;
    }
  }

  addFooters(contractNumber: string) {
    const total = this.pages.length;
    for (let i = 0; i < total; i++) {
      const p = this.pages[i];
      p.drawLine({
        start: { x: MARGIN_X, y: 34 },
        end: { x: A4_WIDTH - MARGIN_X, y: 34 },
        thickness: 0.5,
        color: COLOR_BORDER,
      });
      const leftText = "ГораСчёт · Договор Мурабаха № " + contractNumber;
      const rightText = "Стр. " + (i + 1) + " из " + total;
      p.drawText(sanitize(leftText), {
        x: MARGIN_X,
        y: 21,
        size: 7.8,
        font: this.regular,
        color: COLOR_MUTED,
      });
      const rw = this.regular.widthOfTextAtSize(rightText, 7.8);
      p.drawText(rightText, {
        x: A4_WIDTH - MARGIN_X - rw,
        y: 21,
        size: 7.8,
        font: this.regular,
        color: COLOR_MUTED,
      });
    }
  }
}

function buildSellerLines(org: MurabahaPdfOrg): string[] {
  const lines: string[] = [];
  lines.push(org.legalName || org.name);
  if (org.legalName && org.name && org.legalName !== org.name) {
    lines.push("Магазин: " + org.name);
  }
  const ids: string[] = [];
  if (org.inn) ids.push("ИНН " + org.inn);
  if (org.kpp) ids.push("КПП " + org.kpp);
  if (org.ogrn) ids.push(ogrnLabel(org.ogrn, org.inn) + " " + org.ogrn);
  if (ids.length) lines.push(ids.join(" · "));
  if (org.legalAddress) lines.push("Адрес: " + org.legalAddress);
  if (org.bankName) lines.push("Банк: " + org.bankName);
  if (org.bik) lines.push("БИК: " + org.bik);
  if (org.checkingAccount) lines.push("Р/с: " + org.checkingAccount);
  if (org.corrAccount) lines.push("К/с: " + org.corrAccount);
  if (org.phone) lines.push("Тел.: " + formatPhone(org.phone));
  if (org.email) lines.push("E-mail: " + org.email);
  if (org.signerName) {
    lines.push((org.signerTitle ? org.signerTitle + ": " : "Подписант: ") + org.signerName);
  }
  return lines;
}

function buildBuyerLines(client: MurabahaPdfClient): string[] {
  const lines: string[] = [client.fullName];
  lines.push("Тел.: " + formatPhone(client.phone));
  if (client.birthDate) lines.push("Дата рождения: " + formatDate(client.birthDate));
  lines.push("Паспорт: " + (client.passport || "____________________"));
  if (client.passportIssued) lines.push("Выдан: " + client.passportIssued);
  lines.push("Адрес: " + (client.address || "____________________"));
  return lines;
}

/**
 * Генерирует многостраничный A4 PDF:
 * 1) Договор купли-продажи товара в рассрочку (Мурабаха)
 * 2) Приложение № 1 — График ежемесячных платежей
 * 3) Приложение № 2 — Акт приёма-передачи товара
 */
export async function generateMurabahaContractPdf(data: MurabahaPdfData): Promise<Uint8Array> {
  const fonts = await loadBundledFonts();
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);

  const regular = await doc.embedFont(fonts.regular, { subset: true });
  const bold = await doc.embedFont(fonts.bold, { subset: true });

  const city = data.org.contractCity?.trim() || DEFAULT_CONTRACT_CITY;
  const dateStr = formatDate(data.startDate);
  const sellerName = data.org.legalName?.trim() || data.org.name;
  const financed = Math.max(0, data.total - data.downPayment);
  const regularPayment = data.schedule[0]?.amount ?? (data.termMonths > 0 ? Math.round(financed / data.termMonths) : financed);

  doc.setTitle("Договор Мурабаха № " + data.contractNumber);
  doc.setAuthor(sellerName);
  doc.setSubject("Договор купли-продажи товара в рассрочку (Мурабаха)");
  doc.setCreator("ГораСчёт");

  const w = new PdfWriter(doc, regular, bold);

  // ================= СТРАНИЦА 1+: ДОГОВОР =================
  w.drawCentered("ДОГОВОР КУПЛИ-ПРОДАЖИ ТОВАРА В РАССРОЧКУ (МУРАБАХА)", {
    size: 12.5,
    bold: true,
    color: COLOR_DARK,
    gap: 2,
  });
  w.drawCentered("№ " + data.contractNumber, {
    size: 11,
    bold: true,
    color: COLOR_BRAND,
    gap: 6,
  });

  w.ensureSpace(18);
  w.page.drawText(sanitize("г. " + city), {
    x: MARGIN_X,
    y: w.y - 9.5,
    size: 9.5,
    font: regular,
    color: COLOR_DARK,
  });
  const dateW = regular.widthOfTextAtSize(dateStr, 9.5);
  w.page.drawText(dateStr, {
    x: A4_WIDTH - MARGIN_X - dateW,
    y: w.y - 9.5,
    size: 9.5,
    font: regular,
    color: COLOR_DARK,
  });
  w.y -= 20;

  const sellerIdParts: string[] = [];
  if (data.org.inn) sellerIdParts.push("ИНН " + data.org.inn);
  if (data.org.ogrn) sellerIdParts.push(ogrnLabel(data.org.ogrn, data.org.inn) + " " + data.org.ogrn);
  const sellerSignerPart = data.org.signerName
    ? ", в лице " + (data.org.signerTitle ? data.org.signerTitle + " " : "") + data.org.signerName
    : "";
  const sellerIntro = sellerName + (sellerIdParts.length ? " (" + sellerIdParts.join(", ") + ")" : "") + sellerSignerPart;

  const buyerParts: string[] = ["тел. " + formatPhone(data.client.phone)];
  if (data.client.passport) buyerParts.push("паспорт " + data.client.passport);
  if (data.client.passportIssued) buyerParts.push("выдан " + data.client.passportIssued);
  if (data.client.address) buyerParts.push("адрес: " + data.client.address);
  const buyerIntro = data.client.fullName + " (" + buyerParts.join(", ") + ")";

  w.drawParagraph(
    sellerIntro +
      ", именуемый в дальнейшем «Продавец», с одной стороны, и " +
      buyerIntro +
      ", именуемый(ая) в дальнейшем «Покупатель», с другой стороны, совместно именуемые «Стороны», заключили настоящий договор купли-продажи товара в рассрочку на условиях Мурабаха (далее — «Договор») о нижеследующем:",
    { size: 9.2, gap: 6 },
  );

  w.drawHeading("1. Предмет договора и фиксированная стоимость");
  w.drawParagraph(
    "1.1. Продавец обязуется передать в собственность Покупателя, а Покупатель обязуется принять и оплатить на условиях рассрочки следующий товар:",
    { gap: 5 },
  );

  const productDesc = data.productDetails ? data.productName + " (" + data.productDetails + ")" : data.productName;
  const termDesc = data.intervalDays
    ? data.termMonths + " платежей (каждые " + data.intervalDays + " дн.)"
    : data.termMonths + " мес.";

  w.drawKeyValueGrid([
    ["Наименование товара", productDesc],
    ["Итоговая фиксированная стоимость", fmtRub(data.total)],
    ["Первоначальный взнос", fmtRub(data.downPayment)],
    ["Сумма рассрочки к оплате", fmtRub(financed)],
    ["Срок рассрочки", termDesc],
    ["Ежемесячный (регулярный) платёж", fmtRub(regularPayment)],
    ["Дата первого платежа", formatDate(data.firstDueDate)],
  ]);

  if (data.items && data.items.length > 0) {
    const itemsList = data.items
      .map((it, idx) => (idx + 1) + ") " + it.name + " — " + it.quantity + " шт. x " + fmtRub(it.price))
      .join("; ");
    w.drawParagraph("Состав заказа: " + itemsList + ".", { size: 8.6, color: COLOR_MUTED, gap: 6 });
  }

  w.drawHeading("2. Порядок расчётов");
  w.drawParagraph(
    "2.1. Оплата суммы рассрочки осуществляется Покупателем частями в соответствии с Графиком ежемесячных платежей (Приложение № 1), являющимся неотъемлемой частью настоящего Договора.",
  );
  w.drawParagraph(
    "2.2. Платежи могут производиться наличными в кассу Продавца либо безналичным переводом по реквизитам Продавца, указанным в разделе 5 настоящего Договора. Датой исполнения обязательства по очередному платежу считается дата фактического поступления денежных средств Продавцу.",
  );

  w.drawHeading("3. Особые условия (Мурабаха / Халяль)");
  w.drawCallout("Принципы сделки Мурабаха — 0% годовых, без пеней и штрафов", [
    "3.1. Итоговая стоимость товара согласована Сторонами при заключении настоящего Договора, является окончательной и фиксированной (0% годовых) и не может быть увеличена ни при каких обстоятельствах.",
    "3.2. Проценты за пользование рассрочкой, пени, штрафы и иные неустойки за задержку оплаты не начисляются и не взимаются.",
    "3.3. Покупатель вправе погасить оставшуюся сумму досрочно (полностью или частично) в любой момент без комиссий и дополнительных сборов.",
    "3.4. В случае временных финансовых затруднений Покупатель обязан заблаговременно уведомить Продавца для согласования переноса даты платежа без увеличения стоимости товара.",
  ]);

  w.drawParagraph(
    "3.5. Право собственности на товар переходит к Покупателю с момента подписания Акта приёма-передачи товара (Приложение № 2). Все споры по настоящему Договору Стороны стремятся урегулировать путём добросовестных переговоров.",
    { gap: 6 },
  );

  if (data.guarantors.length > 0) {
    w.drawHeading("4. Поручители");
    for (let i = 0; i < data.guarantors.length; i++) {
      const g = data.guarantors[i];
      const parts = [g.fullName, "тел. " + formatPhone(g.phone)];
      if (g.relation) parts.push(g.relation);
      if (g.passport) parts.push("паспорт " + g.passport);
      w.drawParagraph("4." + (i + 1) + ". " + parts.join(", ") + ".");
    }
  } else {
    w.drawHeading("4. Заключительные положения");
    w.drawParagraph(
      "4.1. Настоящий Договор составлен в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой из Сторон. Неотъемлемыми приложениями к Договору являются: Приложение № 1 (График ежемесячных платежей) и Приложение № 2 (Акт приёма-передачи товара).",
    );
  }

  w.drawHeading("5. Реквизиты и подписи сторон");
  w.drawTwoColumnBlock(
    "ПРОДАВЕЦ",
    buildSellerLines(data.org),
    "ПОКУПАТЕЛЬ",
    buildBuyerLines(data.client),
    true,
  );

  // ================= ПРИЛОЖЕНИЕ № 1: ГРАФИК ПЛАТЕЖЕЙ =================
  w.addPage();
  w.drawParagraph(
    "Приложение № 1 к Договору купли-продажи в рассрочку (Мурабаха) № " + data.contractNumber + " от " + dateStr,
    { size: 8.5, color: COLOR_MUTED, gap: 4 },
  );
  w.drawCentered("ГРАФИК ЕЖЕМЕСЯЧНЫХ ПЛАТЕЖЕЙ", { size: 12, bold: true, color: COLOR_DARK, gap: 2 });
  w.drawCentered("Покупатель: " + data.client.fullName + " · Товар: " + data.productName, {
    size: 9,
    color: COLOR_MUTED,
    gap: 10,
  });

  const cols = [
    { title: "№", width: 38 },
    { title: "Дата платежа", width: 120 },
    { title: "Сумма платежа", width: 140 },
    { title: "Статус / Отметка об оплате", width: CONTENT_WIDTH - 298 },
  ];

  const drawScheduleHeader = () => {
    const h = 22;
    w.ensureSpace(h + 18);
    w.page.drawRectangle({
      x: MARGIN_X,
      y: w.y - h,
      width: CONTENT_WIDTH,
      height: h,
      color: COLOR_BRAND,
    });
    let cx = MARGIN_X;
    for (const col of cols) {
      w.page.drawText(col.title, {
        x: cx + 6,
        y: w.y - 14.5,
        size: 8.8,
        font: bold,
        color: rgb(1, 1, 1),
      });
      cx += col.width;
    }
    w.y -= h;
  };

  drawScheduleHeader();

  let scheduleSum = 0;
  for (let i = 0; i < data.schedule.length; i++) {
    const item = data.schedule[i];
    scheduleSum += item.amount;
    const rowH = 19;
    if (w.y - rowH < MARGIN_BOTTOM) {
      w.addPage();
      drawScheduleHeader();
    }

    if (i % 2 === 1) {
      w.page.drawRectangle({
        x: MARGIN_X,
        y: w.y - rowH,
        width: CONTENT_WIDTH,
        height: rowH,
        color: COLOR_BG_HEADER,
      });
    }
    w.page.drawLine({
      start: { x: MARGIN_X, y: w.y - rowH },
      end: { x: A4_WIDTH - MARGIN_X, y: w.y - rowH },
      thickness: 0.4,
      color: COLOR_BORDER,
    });

    let statusText = "";
    if (item.paidAmount >= item.amount && item.amount > 0) {
      statusText = "Оплачен" + (item.paidAt ? " " + formatDate(item.paidAt) : "");
    } else if (item.paidAmount > 0) {
      statusText = "Частично: " + fmtRub(item.paidAmount);
    }

    const cells = [
      String(item.index),
      formatDate(item.dueDate),
      fmtRub(item.amount),
      statusText,
    ];
    let cx = MARGIN_X;
    for (let c = 0; c < cols.length; c++) {
      w.page.drawText(sanitize(cells[c]), {
        x: cx + 6,
        y: w.y - 13,
        size: 8.7,
        font: c === 2 ? bold : regular,
        color: COLOR_DARK,
      });
      cx += cols[c].width;
    }
    w.y -= rowH;
  }

  const totalRowH = 23;
  w.ensureSpace(totalRowH + 80);
  w.page.drawRectangle({
    x: MARGIN_X,
    y: w.y - totalRowH,
    width: CONTENT_WIDTH,
    height: totalRowH,
    color: COLOR_BG_SOFT,
    borderColor: COLOR_BRAND,
    borderWidth: 0.6,
  });
  w.page.drawText("ИТОГО ПО ГРАФИКУ", {
    x: MARGIN_X + 6,
    y: w.y - 15,
    size: 9,
    font: bold,
    color: COLOR_BRAND,
  });
  w.page.drawText(fmtRub(scheduleSum), {
    x: MARGIN_X + cols[0].width + cols[1].width + 6,
    y: w.y - 15,
    size: 9.2,
    font: bold,
    color: COLOR_DARK,
  });
  w.page.drawText("0% годовых, без пеней и штрафов", {
    x: MARGIN_X + cols[0].width + cols[1].width + cols[2].width + 6,
    y: w.y - 15,
    size: 8,
    font: regular,
    color: COLOR_MUTED,
  });
  w.y -= totalRowH + 10;

  w.drawParagraph(
    "Первоначальный взнос: " + fmtRub(data.downPayment) + " · Сумма по графику: " + fmtRub(scheduleSum) + " · Итоговая фиксированная стоимость договора: " + fmtRub(data.total) + ".",
    { size: 8.8, color: COLOR_DARK, gap: 14 },
  );

  w.drawTwoColumnBlock(
    "ПРОДАВЕЦ",
    [sellerName, data.org.signerName ? (data.org.signerTitle ? data.org.signerTitle + ": " : "") + data.org.signerName : ""].filter(Boolean),
    "ПОКУПАТЕЛЬ",
    [data.client.fullName, "С графиком платежей ознакомлен(а) и согласен(на)."],
    true,
  );

  // ================= ПРИЛОЖЕНИЕ № 2: АКТ ПРИЁМА-ПЕРЕДАЧИ =================
  w.addPage();
  w.drawParagraph(
    "Приложение № 2 к Договору купли-продажи в рассрочку (Мурабаха) № " + data.contractNumber + " от " + dateStr,
    { size: 8.5, color: COLOR_MUTED, gap: 4 },
  );
  w.drawCentered("АКТ ПРИЁМА-ПЕРЕДАЧИ ТОВАРА", { size: 12.5, bold: true, color: COLOR_DARK, gap: 6 });

  w.ensureSpace(18);
  w.page.drawText(sanitize("г. " + city), {
    x: MARGIN_X,
    y: w.y - 9.5,
    size: 9.5,
    font: regular,
    color: COLOR_DARK,
  });
  w.page.drawText(dateStr, {
    x: A4_WIDTH - MARGIN_X - dateW,
    y: w.y - 9.5,
    size: 9.5,
    font: regular,
    color: COLOR_DARK,
  });
  w.y -= 22;

  w.drawParagraph(
    "Настоящим Актом подтверждается, что во исполнение Договора купли-продажи товара в рассрочку (Мурабаха) № " + data.contractNumber + " от " + dateStr + " Продавец (" + sellerName + ") передал, а Покупатель (" + data.client.fullName + ") принял следующий товар:",
    { gap: 8 },
  );

  const actCols = [
    { title: "№", width: 34 },
    { title: "Наименование товара и характеристики", width: CONTENT_WIDTH - 214 },
    { title: "Кол-во", width: 60 },
    { title: "Стоимость", width: 120 },
  ];

  const actHeaderH = 22;
  w.ensureSpace(actHeaderH + 40);
  w.page.drawRectangle({
    x: MARGIN_X,
    y: w.y - actHeaderH,
    width: CONTENT_WIDTH,
    height: actHeaderH,
    color: COLOR_BRAND,
  });
  let acx = MARGIN_X;
  for (const col of actCols) {
    w.page.drawText(col.title, {
      x: acx + 6,
      y: w.y - 14.5,
      size: 8.8,
      font: bold,
      color: rgb(1, 1, 1),
    });
    acx += col.width;
  }
  w.y -= actHeaderH;

  const actRows: { name: string; qty: string; sum: string }[] =
    data.items && data.items.length > 0
      ? data.items.map((it) => ({
          name: it.name,
          qty: String(it.quantity) + " шт.",
          sum: fmtRub(it.price * it.quantity),
        }))
      : [{ name: productDesc, qty: "1 шт.", sum: fmtRub(data.total) }];

  for (let i = 0; i < actRows.length; i++) {
    const r = actRows[i];
    const nameLines = wrapText(r.name, regular, 8.8, actCols[1].width - 12);
    const rowH = Math.max(20, nameLines.length * 12.5 + 8);
    w.ensureSpace(rowH);

    w.page.drawLine({
      start: { x: MARGIN_X, y: w.y - rowH },
      end: { x: A4_WIDTH - MARGIN_X, y: w.y - rowH },
      thickness: 0.4,
      color: COLOR_BORDER,
    });
    w.page.drawText(String(i + 1), { x: MARGIN_X + 6, y: w.y - 13, size: 8.8, font: regular, color: COLOR_DARK });
    let ny = w.y - 13;
    for (const nl of nameLines) {
      w.page.drawText(nl, { x: MARGIN_X + actCols[0].width + 6, y: ny, size: 8.8, font: regular, color: COLOR_DARK });
      ny -= 12.5;
    }
    w.page.drawText(r.qty, {
      x: MARGIN_X + actCols[0].width + actCols[1].width + 6,
      y: w.y - 13,
      size: 8.8,
      font: regular,
      color: COLOR_DARK,
    });
    w.page.drawText(r.sum, {
      x: MARGIN_X + actCols[0].width + actCols[1].width + actCols[2].width + 6,
      y: w.y - 13,
      size: 8.8,
      font: bold,
      color: COLOR_DARK,
    });
    w.y -= rowH;
  }

  const actTotalH = 22;
  w.ensureSpace(actTotalH + 90);
  w.page.drawRectangle({
    x: MARGIN_X,
    y: w.y - actTotalH,
    width: CONTENT_WIDTH,
    height: actTotalH,
    color: COLOR_BG_SOFT,
  });
  w.page.drawText("Итоговая фиксированная стоимость по договору:", {
    x: MARGIN_X + 6,
    y: w.y - 14.5,
    size: 8.8,
    font: bold,
    color: COLOR_BRAND,
  });
  w.page.drawText(fmtRub(data.total), {
    x: MARGIN_X + actCols[0].width + actCols[1].width + actCols[2].width + 6,
    y: w.y - 14.5,
    size: 9.2,
    font: bold,
    color: COLOR_DARK,
  });
  w.y -= actTotalH + 12;

  w.drawParagraph(
    "1. Товар осмотрен Покупателем в присутствии Продавца, передан в исправном состоянии, надлежащем качестве и полной комплектации.",
  );
  w.drawParagraph(
    "2. Претензий к внешнему виду, качеству, комплектности и работоспособности товара на момент передачи Покупатель не имеет.",
  );
  w.drawParagraph(
    "3. Настоящий Акт составлен в двух экземплярах, имеющих одинаковую юридическую силу, по одному для каждой из Сторон.",
    { gap: 18 },
  );

  w.drawTwoColumnBlock(
    "ТОВАР ПЕРЕДАЛ (ПРОДАВЕЦ)",
    [sellerName, ...(data.org.inn ? ["ИНН " + data.org.inn] : []), ...(data.org.signerName ? [(data.org.signerTitle ? data.org.signerTitle + ": " : "") + data.org.signerName] : [])],
    "ТОВАР ПРИНЯЛ (ПОКУПАТЕЛЬ)",
    [data.client.fullName, "Товар получен в полном объёме, претензий не имею."],
    true,
  );

  w.addFooters(data.contractNumber);

  return doc.save();
}
