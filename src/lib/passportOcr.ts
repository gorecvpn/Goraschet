export interface ParsedRussianPassport {
  fullName: string | null;
  passport: string | null;
  birthDate: string | null;
  address: string | null;
}

const MRZ_LATIN_TO_CYR: Record<string, string> = {
  A: "А", B: "Б", V: "В", G: "Г", D: "Д", E: "Е", "2": "Ё", J: "Ж", Z: "З",
  I: "И", Q: "Й", K: "К", L: "Л", M: "М", N: "Н", O: "О", P: "П", R: "Р",
  S: "С", T: "Т", U: "У", F: "Ф", H: "Х", C: "Ц", "3": "Ч", "4": "Ш",
  W: "Щ", X: "Ъ", Y: "Ы", "9": "Ь", "6": "Э", "7": "Ю", "8": "Я",
};

function toTitleCaseWord(word: string): string {
  const clean = word.trim();
  if (!clean) return "";
  return clean
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ""))
    .join("-");
}

function normalizeFullName(raw: string): string | null {
  const words = raw
    .replace(/[^А-Яа-яЁё\-\s]/g, " ")
    .trim()
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (words.length < 2) return null;
  return words.slice(0, 3).map(toTitleCaseWord).join(" ");
}

function translitMrzName(mrzPart: string): string {
  return mrzPart
    .toUpperCase()
    .split("")
    .map((ch) => MRZ_LATIN_TO_CYR[ch] ?? (ch === "-" ? "-" : ""))
    .join("");
}

function parseDateToken(dd: string, mm: string, yyyy: string): string | null {
  const d = parseInt(dd, 10);
  const m = parseInt(mm, 10);
  const y = parseInt(yyyy, 10);
  if (!Number.isInteger(d) || !Number.isInteger(m) || !Number.isInteger(y)) return null;
  if (y < 1920 || y > 2020 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

function parseMrz(text: string): Partial<ParsedRussianPassport> {
  const result: Partial<ParsedRussianPassport> = {};
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+/g, "").toUpperCase())
    .filter((l) => l.length >= 30);

  const line1 = lines.find((l) => l.startsWith("PNRUS") || l.startsWith("P<RUS"));
  if (line1) {
    const body = line1.slice(5);
    const [surnameRaw, rest = ""] = body.split("<<");
    const givenParts = rest.split("<").filter(Boolean);
    const parts = [surnameRaw, ...givenParts]
      .map(translitMrzName)
      .filter((w) => w.length >= 2);
    if (parts.length >= 2) {
      result.fullName = parts.slice(0, 3).map(toTitleCaseWord).join(" ");
    }
  }

  // Line 2 of Russian internal passport MRZ:
  // pos 0..8: 9 digits (3 digits of series + 6 digits of number), pos 13..18: YYMMDD birth date, pos 28: 4th digit of series
  const line2 = lines.find((l) => /^[0-9]{9}[0-9<]RUS[0-9]{6}[0-9][MF<]/.test(l));
  if (line2) {
    const s3 = line2.slice(0, 3);
    const num6 = line2.slice(3, 9);
    const s4 = line2.length > 28 && /[0-9]/.test(line2[28]) ? line2[28] : "";
    if (s4) {
      result.passport = `${s3}${s4} ${num6}`;
    }
    const yy = parseInt(line2.slice(13, 15), 10);
    const mm = line2.slice(15, 17);
    const dd = line2.slice(17, 19);
    const fullYear = yy <= 25 ? 2000 + yy : 1900 + yy;
    const iso = parseDateToken(dd, mm, String(fullYear));
    if (iso) result.birthDate = iso;
  }

  return result;
}

function extractLabeledField(lines: string[], labelRe: RegExp): string | null {
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = labelRe.exec(line);
    if (!m) continue;
    const sameLine = line.slice(m.index + m[0].length).replace(/^[:\s—\-]+/, "").trim();
    if (sameLine && /[А-Яа-яЁё0-9]/.test(sameLine)) {
      return sameLine;
    }
    const nextLine = lines[i + 1]?.trim();
    if (nextLine && /[А-Яа-яЁё0-9]/.test(nextLine)) {
      return nextLine;
    }
  }
  return null;
}

function extractPassportNumber(text: string): string | null {
  // Prefer explicit "Серия ... Номер ..." or "Паспорт ..."
  const explicit = /(?:паспорт|серия)[^0-9\n]{0,16}(\d{2})\s*(\d{2})[^0-9\n]{0,16}(\d{6})/i.exec(text);
  if (explicit) {
    return `${explicit[1]}${explicit[2]} ${explicit[3]}`;
  }

  // Standard patterns: "45 12 345678", "4512 345678", "4512 № 345678"
  const spaced = /(?:^|[^\d+])(\d{2})[\s-](\d{2})[\s№#-](\d{6})(?!\d)/m.exec(text);
  if (spaced) {
    const series = spaced[1] + spaced[2];
    if (!series.startsWith("79") && !series.startsWith("89")) {
      return `${series} ${spaced[3]}`;
    }
  }

  const fourSix = /(?:^|[^\d+])(\d{4})[\s№#-]+(\d{6})(?!\d)/m.exec(text);
  if (fourSix) {
    const series = fourSix[1];
    if (!series.startsWith("79") && !series.startsWith("89") && !/^19\d\d$|^20\d\d$/.test(series)) {
      return `${series} ${fourSix[2]}`;
    }
  }

  const compact = /(?:^|[^\d+])(\d{10})(?!\d)/m.exec(text);
  if (compact) {
    const digits = compact[1];
    if (!digits.startsWith("79") && !digits.startsWith("89") && !digits.startsWith("9")) {
      return `${digits.slice(0, 4)} ${digits.slice(4)}`;
    }
  }

  return null;
}

function extractBirthDate(text: string): string | null {
  // Prefer date near "Дата рождения" / "Рожд"
  const nearLabel = /(?:дата\s+рождения|рожд\.?|рождения)[^\d]{0,25}(\d{2})[.\-/](\d{2})[.\-/](\d{4})/i.exec(text);
  if (nearLabel) {
    const iso = parseDateToken(nearLabel[1], nearLabel[2], nearLabel[3]);
    if (iso) return iso;
  }

  // Fallback: collect all DD.MM.YYYY dates, ignore obvious issue dates (near "выдан")
  const allMatches = [...text.matchAll(/(\d{2})[.\-/](\d{2})[.\-/](\d{4})/g)];
  const currentYear = new Date().getUTCFullYear();
  for (const m of allMatches) {
    const before = text.slice(Math.max(0, (m.index ?? 0) - 35), m.index ?? 0).toLowerCase();
    if (before.includes("выдан") || before.includes("выдач")) continue;
    const year = parseInt(m[3], 10);
    if (year >= 1925 && year <= currentYear - 14) {
      const iso = parseDateToken(m[1], m[2], m[3]);
      if (iso) return iso;
    }
  }
  return null;
}

function extractAddress(lines: string[], fullText: string): string | null {
  const labeled = extractLabeledField(
    lines,
    /(?:место\s+жительства|адрес\s+регистрации|адрес|зарегистрирован(?:а)?)/i
  );
  if (labeled && labeled.length >= 6) {
    return labeled.replace(/\s+/g, " ").trim();
  }

  // Heuristic: line containing typical Russian address markers
  const addrMatch = fullText.match(
    /(?:^|\n)([^\n]{0,40}(?:г\.|гор\.|с\.|пос\.|респ\.|обл\.|край)[^\n]{3,90}(?:ул\.|пр-кт|пр\.|пер\.|д\.|кв\.)[^\n]{1,60})/i
  );
  if (addrMatch) {
    return addrMatch[1].replace(/\s+/g, " ").trim();
  }
  return null;
}

function extractFullName(lines: string[]): string | null {
  const fioLabeled = extractLabeledField(lines, /(?:ф\.?\s*и\.?\s*о\.?|фамилия,?\s*имя,?\s*отчество)/i);
  if (fioLabeled) {
    const norm = normalizeFullName(fioLabeled);
    if (norm) return norm;
  }

  const surname = extractLabeledField(lines, /фамилия/i);
  const firstName = extractLabeledField(lines, /(?:^|\s)имя(?![а-яё])/i);
  const patronymic = extractLabeledField(lines, /отчество/i);
  if (surname && firstName) {
    const combined = [surname, firstName, patronymic].filter(Boolean).join(" ");
    const norm = normalizeFullName(combined);
    if (norm) return norm;
  }

  // Fallback: look for a line of 3 uppercase Russian words (typical OCR dump)
  const stopWords = new Set([
    "РОССИЙСКАЯ", "ФЕДЕРАЦИЯ", "ПАСПОРТ", "ГРАЖДАНИНА", "ОТДЕЛОМ", "УФМС",
    "МВД", "РОССИИ", "ПО", "ГОРОДУ", "РАЙОНУ", "РЕСПУБЛИКЕ", "ОБЛАСТИ",
    "ЧЕЧЕНСКОЙ", "ДАТА", "ВЫДАЧИ", "КОД", "ПОДРАЗДЕЛЕНИЯ", "МЕСТО", "РОЖДЕНИЯ",
  ]);
  for (const line of lines) {
    const clean = line.replace(/[^А-ЯЁ\-\s]/g, " ").trim();
    const words = clean.split(/\s+/).filter((w) => w.length >= 2);
    if (words.length === 3 && words.every((w) => !stopWords.has(w))) {
      const norm = normalizeFullName(words.join(" "));
      if (norm) return norm;
    }
  }

  return null;
}

/**
 * Извлекает ФИО, серию/номер паспорта, дату рождения и адрес из распознанного текста паспорта РФ.
 * Поддерживает как обычный текст со страниц паспорта, так и машиночитаемую зону (MRZ).
 */
export function parseRussianPassportText(rawText: string): ParsedRussianPassport {
  const text = (rawText ?? "").replace(/\r\n/g, "\n").replace(/\u00a0/g, " ").trim();
  if (!text) {
    return { fullName: null, passport: null, birthDate: null, address: null };
  }

  const lines = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const mrz = parseMrz(text);
  const fullName = extractFullName(lines) ?? mrz.fullName ?? null;
  const passport = mrz.passport ?? extractPassportNumber(text) ?? null;
  const birthDate = extractBirthDate(text) ?? mrz.birthDate ?? null;
  const address = extractAddress(lines, text) ?? null;

  return { fullName, passport, birthDate, address };
}
