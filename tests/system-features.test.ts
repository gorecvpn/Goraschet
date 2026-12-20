import { describe, it, expect, vi } from "vitest";
import ExcelJS from "exceljs";
import { gunzipSync } from "zlib";

vi.mock("../src/lib/db", () => ({ prisma: {} }));

import { ACTION_LABEL, auditEntityCategory, diffFields, formatAuditDetails } from "../src/lib/audit";
import {
  DEFAULT_DIGEST_HOUR_MSK,
  formatMorningDigestMessage,
  isMorningDigestDue,
  resolveDigestChatIds,
} from "../src/lib/morningDigest";
import { BACKUP_GZIP_THRESHOLD_BYTES, BACKUP_TELEGRAM_MAX_BYTES, maybeCompressBackup } from "../src/lib/backup";
import { buildOrgBackupExcelBuffer, MAX_EXCEL_ROWS_PER_SHEET } from "../src/lib/backupFormats";
import { generateMurabahaContractPdf } from "../src/lib/contractPdf";
import {
  classifyPaymentReminder,
  DEFAULT_TEMPLATE_DUE_TODAY,
  DEFAULT_TEMPLATE_GENTLE_OVERDUE,
  DEFAULT_TEMPLATE_UPCOMING,
} from "../src/lib/remindersPure";
import { applicationScope, clientScope, contractScope } from "../src/lib/access";
import { buildClientMessageTemplates } from "../src/lib/clientMessageTemplates";

const HARAM_RE = /пен[яией]|штраф|процент|неустойк|коллектор|судебн|взыскан/i;

describe("(a, g) Аудит договоров, платежей и история тарифов", () => {
  it("diffFields фиксирует только изменившиеся поля (было → стало)", () => {
    const before = { name: "Базовый", minMonths: 3, maxMonths: 12, markupBp: 1500, active: true };
    const after = { name: "Базовый", minMonths: 3, maxMonths: 24, markupBp: 1800, active: true };
    const diff = diffFields(before, after, ["name", "minMonths", "maxMonths", "markupBp", "active"]);
    expect(Object.keys(diff)).toEqual(["maxMonths", "markupBp"]);
    expect(diff.maxMonths).toEqual({ from: 12, to: 24 });
    expect(diff.markupBp).toEqual({ from: 1500, to: 1800 });
  });

  it("formatAuditDetails читаемо форматирует изменения тарифа и платежа", () => {
    const tariffText = formatAuditDetails({
      name: "Стандарт",
      changes: { markupBp: { from: 1500, to: 2000 }, maxMonths: { from: 12, to: 24 } },
    });
    expect(tariffText).toContain("«Стандарт»");
    expect(tariffText).toContain("Наценка: 15% → 20%");
    expect(tariffText).toContain("Макс. срок (мес.): 12 → 24");

    const payText = formatAuditDetails({
      contract: 7,
      client: "Ахмедов Муса",
      amount: 1500000,
      cashbox: "Основная",
      date: "2026-12-20",
    });
    expect(payText).toContain("Договор №7");
    expect(payText).toContain("Ахмедов Муса");
    expect(payText).toContain("касса: Основная");
  });

  it("auditEntityCategory и ACTION_LABEL покрывают договоры, платежи, тарифы и дайджест", () => {
    expect(auditEntityCategory("contract", "contract.update")).toBe("contract");
    expect(auditEntityCategory("payment", "payment.create")).toBe("payment");
    expect(auditEntityCategory("tariff", "tariff.create")).toBe("tariff");
    expect(ACTION_LABEL["tariff.create"]).toBeTruthy();
    expect(ACTION_LABEL["tariff.update"]).toBeTruthy();
    expect(ACTION_LABEL["tariff.delete"]).toBeTruthy();
    expect(ACTION_LABEL["digest.telegram_send"]).toBeTruthy();
  });
});

describe("(b) Утренний дайджест владельцу в Telegram", () => {
  it("отправляется с 09:00 МСК и дедуплицируется в рамках дня", () => {
    expect(DEFAULT_DIGEST_HOUR_MSK).toBe(9);
    expect(isMorningDigestDue(new Date("2026-12-21T08:59:00+03:00"), false)).toBe(false);
    expect(isMorningDigestDue(new Date("2026-12-21T09:00:00+03:00"), false)).toBe(true);
    expect(isMorningDigestDue(new Date("2026-12-21T10:30:00+03:00"), true)).toBe(false);
  });

  it("формирует понятный дайджест со всеми показателями и без харамного тона", () => {
    const msg = formatMorningDigestMessage({
      orgName: "Исмаил Администратор",
      dateLabel: "21.12.2026",
      newApplications: 3,
      overdueContracts: 2,
      overdueAmount: 4500000,
      dueTodayCount: 4,
      dueTodayAmount: 8000000,
      pendingReminders: 5,
    });
    expect(msg).toContain("ГораСчёт");
    expect(msg).toContain("Новые заявки: 3");
    expect(msg).toContain("Просроченные договоры: 2");
    expect(msg).toContain("Ожидается платежей сегодня: 4");
    expect(msg).toContain("Напоминания, требующие внимания: 5");
    expect(msg).not.toMatch(HARAM_RE);
  });

  it("resolveDigestChatIds дедуплицирует chatId и использует backupTelegramChatId как fallback", () => {
    expect(resolveDigestChatIds(["123", " 123 ", null], "999")).toEqual(["123"]);
    expect(resolveDigestChatIds([null, ""], "999")).toEqual(["999"]);
    expect(resolveDigestChatIds([], null)).toEqual([]);
  });
});

describe("(c) Лимиты размера и сжатие бэкапов", () => {
  it("maybeCompressBackup сжимает файлы больше порога в .gz и не трогает маленькие", () => {
    expect(BACKUP_GZIP_THRESHOLD_BYTES).toBe(10 * 1024 * 1024);
    expect(BACKUP_TELEGRAM_MAX_BYTES).toBe(49 * 1024 * 1024);

    const small = Buffer.from("hello world");
    const rSmall = maybeCompressBackup(small, "b.json", "application/json", 100);
    expect(rSmall.compressed).toBe(false);
    expect(rSmall.filename).toBe("b.json");

    const big = Buffer.from("A".repeat(500));
    const rBig = maybeCompressBackup(big, "b.json", "application/json", 100);
    expect(rBig.compressed).toBe(true);
    expect(rBig.filename).toBe("b.json.gz");
    expect(rBig.mime).toBe("application/gzip");
    expect(gunzipSync(rBig.buf).toString("utf8")).toBe("A".repeat(500));
  });

  it("buildOrgBackupExcelBuffer ограничивает число строк на лист и пишет предупреждение на «Сводка»", async () => {
    expect(MAX_EXCEL_ROWS_PER_SHEET).toBe(50_000);
    const snap = {
      exportedAt: "2026-12-20T20:00:00.000Z",
      organization: { id: "o1", name: "Тест", code: "test", contractPrefix: "Д-" },
      clients: [
        { id: "c1", fullName: "Клиент 1", phone: "79001111111" },
        { id: "c2", fullName: "Клиент 2", phone: "79002222222" },
        { id: "c3", fullName: "Клиент 3", phone: "79003333333" },
      ],
      contracts: [],
      payments: [],
      cashboxes: [],
      cashTransactions: [],
      investors: [],
      products: [],
      users: [],
    };
    const buf = await buildOrgBackupExcelBuffer(snap, { maxRowsPerSheet: 2 });
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const clientsSheet = wb.getWorksheet("Клиенты")!;
    expect(clientsSheet.rowCount).toBe(3); // 1 header + 2 rows
    const summaryText = wb.getWorksheet("Сводка")!.getSheetValues().flat().join(" ");
    expect(summaryText).toContain("Ограничение строк Excel");
    expect(summaryText).toContain("Клиенты (показано 2 из 3)");
  });
});

describe("(d) Печатный PDF-договор Мурабаха", () => {
  it("генерирует валидный PDF с графиком платежей и кириллицей", async () => {
    const bytes = await generateMurabahaContractPdf({
      contractNumber: "Д-1",
      startDate: new Date("2026-12-20T00:00:00Z"),
      firstDueDate: new Date("2027-01-20T00:00:00Z"),
      productName: "Смартфон 18 Про",
      price: 10000000,
      markup: 2000000,
      total: 12000000,
      downPayment: 2000000,
      termMonths: 4,
      org: { name: "Исмаил Администратор", contractCity: "Грозный" },
      client: { fullName: "Иванов Иван Иванович", phone: "79991112233" },
      guarantors: [],
      schedule: [
        { index: 1, dueDate: new Date("2027-01-20T00:00:00Z"), amount: 2500000, paidAmount: 0 },
        { index: 2, dueDate: new Date("2027-02-20T00:00:00Z"), amount: 2500000, paidAmount: 0 },
      ],
    });
    expect(bytes.length).toBeGreaterThan(2000);
    expect(Buffer.from(bytes.slice(0, 5)).toString("ascii")).toBe("%PDF-");
  });
});

describe("(e) Напоминания до наступления просрочки (Мурабаха)", () => {
  it("шаблоны строго халяльные и классификация срабатывает до срока и в день платежа", () => {
    for (const tpl of [DEFAULT_TEMPLATE_UPCOMING, DEFAULT_TEMPLATE_DUE_TODAY, DEFAULT_TEMPLATE_GENTLE_OVERDUE]) {
      expect(tpl).not.toMatch(HARAM_RE);
    }
    const now = new Date("2026-12-20T10:00:00+03:00");
    expect(classifyPaymentReminder(new Date("2026-12-23T00:00:00Z"), now, 3, true)).toBe("UPCOMING");
    expect(classifyPaymentReminder(new Date("2026-12-20T00:00:00Z"), now, 3, true)).toBe("DUE_TODAY");
    expect(classifyPaymentReminder(new Date("2026-12-20T00:00:00Z"), now, 3, false)).toBeNull();
  });
});

describe("(f) RBAC менеджеров (видимость только своих клиентов и договоров)", () => {
  const restrictedMgr = { id: "m1", orgId: "o1", role: "MANAGER" as const, seeAllClients: false };
  const allMgr = { id: "m2", orgId: "o1", role: "MANAGER" as const, seeAllClients: true };
  const owner = { id: "own1", orgId: "o1", role: "OWNER" as const, seeAllClients: false };

  it("ограниченный менеджер ограничен managerId в clientScope, contractScope и applicationScope", () => {
    expect(clientScope(restrictedMgr)).toEqual({ orgId: "o1", managerId: "m1" });
    expect(contractScope(restrictedMgr)).toEqual({ orgId: "o1", managerId: "m1" });
    expect(applicationScope(restrictedMgr)).toEqual({
      orgId: "o1",
      OR: [{ contractId: null }, { contract: { orgId: "o1", managerId: "m1" } }],
    });
  });

  it("владелец и менеджер с seeAllClients=true видят всю компанию", () => {
    expect(clientScope(owner)).toEqual({ orgId: "o1" });
    expect(contractScope(owner)).toEqual({ orgId: "o1" });
    expect(applicationScope(owner)).toEqual({ orgId: "o1" });
    expect(clientScope(allMgr)).toEqual({ orgId: "o1" });
    expect(contractScope(allMgr)).toEqual({ orgId: "o1" });
    expect(applicationScope(allMgr)).toEqual({ orgId: "o1" });
  });
});

describe("(h) Шаблоны сообщений для клиентов", () => {
  it("генерирует 3 халяльных шаблона с автоподстановкой и ссылками WhatsApp / Telegram", () => {
    const list = buildClientMessageTemplates({
      clientFullName: "Ахмедов Муса Алиевич",
      clientPhone: "+7 (928) 123-45-67",
      contractNumber: "Д-12",
      productName: "Смартфон 18 Про",
      total: 12000000,
      downPayment: 2000000,
      termMonths: 6,
      firstDueDateLabel: "20.01.2027",
      nextPaymentAmount: 1666700,
      nextPaymentDateLabel: "20.01.2027",
      overdueAmount: 1666700,
      remaining: 10000000,
      companyName: "ГораСчёт Грозный",
    });

    expect(list.map((x) => x.id)).toEqual(["payment_reminder", "gentle_overdue", "new_contract"]);
    for (const tpl of list) {
      expect(tpl.text).toContain("Муса");
      expect(tpl.text).toContain("Д-12");
      expect(tpl.text).toContain("Смартфон 18 Про");
      expect(tpl.text).toContain("ГораСчёт Грозный");
      expect(tpl.text).not.toMatch(HARAM_RE);
      expect(tpl.waUrl).toMatch(/^https:\/\/wa\.me\/79281234567\?text=/);
      expect(tpl.tgUrl).toMatch(/^https:\/\/t\.me\/\+79281234567\?text=/);
    }
    expect(list[2].text).toContain("Мурабаха");
    expect(list[2].text).toContain("20.01.2027");
  });
});
