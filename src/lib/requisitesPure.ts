/** Чистые функции валидации и форматирования реквизитов ИП / ООО. */

export const DEFAULT_CONTRACT_CITY = "Грозный";

export interface CompanyRequisites {
  legalName: string | null;
  inn: string | null;
  kpp: string | null;
  ogrn: string | null;
  legalAddress: string | null;
  bankName: string | null;
  bik: string | null;
  checkingAccount: string | null;
  corrAccount: string | null;
  signerName: string | null;
  signerTitle: string | null;
  contractCity: string | null;
}

export type CompanyRequisitesInput = Partial<Record<keyof CompanyRequisites, string | null | undefined>>;

function cleanText(raw: string | null | undefined, maxLen = 300): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  return s.length > maxLen ? s.slice(0, maxLen) : s;
}

function cleanDigits(raw: string | null | undefined): string | null {
  const s = (raw ?? "").replace(/\D/g, "");
  return s ? s : null;
}

/** Проверка контрольной суммы российского ИНН (10 или 12 цифр). */
export function isValidInnChecksum(inn: string): boolean {
  if (!/^(\d{10}|\d{12})$/.test(inn)) return false;
  const d = inn.split("").map(Number);
  if (d.length === 10) {
    const w = [2, 4, 10, 3, 5, 9, 4, 6, 8];
    const ctrl = (w.reduce((s, k, i) => s + k * d[i], 0) % 11) % 10;
    return ctrl === d[9];
  }
  const w1 = [7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
  const w2 = [3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8];
  const c1 = (w1.reduce((s, k, i) => s + k * d[i], 0) % 11) % 10;
  const c2 = (w2.reduce((s, k, i) => s + k * d[i], 0) % 11) % 10;
  return c1 === d[10] && c2 === d[11];
}

export type RequisitesValidationResult =
  | { ok: true; data: CompanyRequisites }
  | { ok: false; error: string };

/**
 * Нормализация и проверка реквизитов ИП / ООО.
 * Все поля опциональны (можно сохранять постепенно), но заполненные числовые коды должны соответствовать формату РФ.
 */
export function parseAndValidateRequisites(input: CompanyRequisitesInput): RequisitesValidationResult {
  const legalName = cleanText(input.legalName, 250);
  const inn = cleanDigits(input.inn);
  const kpp = cleanDigits(input.kpp);
  const ogrn = cleanDigits(input.ogrn);
  const legalAddress = cleanText(input.legalAddress, 400);
  const bankName = cleanText(input.bankName, 250);
  const bik = cleanDigits(input.bik);
  const checkingAccount = cleanDigits(input.checkingAccount);
  const corrAccount = cleanDigits(input.corrAccount);
  const signerName = cleanText(input.signerName, 180);
  const signerTitle = cleanText(input.signerTitle, 180);
  const contractCity = cleanText(input.contractCity, 120);

  if (inn && !/^(\d{10}|\d{12})$/.test(inn)) {
    return { ok: false, error: "ИНН должен содержать 10 цифр (для ООО) или 12 цифр (для ИП)" };
  }
  if (kpp && !/^\d{9}$/.test(kpp)) {
    return { ok: false, error: "КПП должен содержать ровно 9 цифр" };
  }
  if (ogrn && !/^(\d{13}|\d{15})$/.test(ogrn)) {
    return { ok: false, error: "ОГРН должен содержать 13 цифр (для ООО), а ОГРНИП — 15 цифр (для ИП)" };
  }
  if (bik && !/^\d{9}$/.test(bik)) {
    return { ok: false, error: "БИК банка должен содержать ровно 9 цифр" };
  }
  if (checkingAccount && !/^\d{20}$/.test(checkingAccount)) {
    return { ok: false, error: "Расчётный счёт (р/с) должен содержать ровно 20 цифр" };
  }
  if (corrAccount && !/^\d{20}$/.test(corrAccount)) {
    return { ok: false, error: "Корреспондентский счёт (к/с) должен содержать ровно 20 цифр" };
  }

  return {
    ok: true,
    data: {
      legalName,
      inn,
      kpp,
      ogrn,
      legalAddress,
      bankName,
      bik,
      checkingAccount,
      corrAccount,
      signerName,
      signerTitle,
      contractCity,
    },
  };
}

/** Определяет подпись для ОГРН / ОГРНИП по длине номера или ИНН. */
export function ogrnLabel(ogrn: string | null | undefined, inn?: string | null): string {
  if (ogrn && ogrn.length === 15) return "ОГРНИП";
  if (ogrn && ogrn.length === 13) return "ОГРН";
  if (inn && inn.length === 12) return "ОГРНИП";
  return "ОГРН";
}

/** Проверяет, заполнены ли основные юридические реквизиты компании. */
export function hasBasicRequisites(r: Partial<CompanyRequisites>): boolean {
  return Boolean(r.legalName && r.inn);
}

/** Короткая сводка реквизитов для карточки компании или PDF. */
export function formatRequisitesLines(r: Partial<CompanyRequisites> & { name?: string; phone?: string | null; email?: string | null }): string[] {
  const lines: string[] = [];
  const title = r.legalName || r.name;
  if (title) lines.push(title);
  const ids: string[] = [];
  if (r.inn) ids.push("ИНН " + r.inn);
  if (r.kpp) ids.push("КПП " + r.kpp);
  if (r.ogrn) ids.push(ogrnLabel(r.ogrn, r.inn) + " " + r.ogrn);
  if (ids.length) lines.push(ids.join(" · "));
  if (r.legalAddress) lines.push("Адрес: " + r.legalAddress);
  if (r.bankName) lines.push("Банк: " + r.bankName);
  if (r.bik) lines.push("БИК: " + r.bik);
  if (r.checkingAccount) lines.push("Р/с: " + r.checkingAccount);
  if (r.corrAccount) lines.push("К/с: " + r.corrAccount);
  if (r.phone) lines.push("Тел.: " + r.phone);
  if (r.email) lines.push("E-mail: " + r.email);
  return lines;
}
