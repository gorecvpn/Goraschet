import { telegramPostWithRetry } from "./telegramApi";
import { gzipSync } from "zlib";
import { prisma } from "./db";
import { BACKUP_FORMAT_LABELS, buildOrgBackup1cBuffer, buildOrgBackupExcelBuffer, parseBackupFormats, type BackupFormat } from "./backupFormats";

/** Поля, которые никогда не должны попадать в бэкап. */
export const BACKUP_FORBIDDEN_KEYS = [
  "passwordHash",
  "telegramBotToken",
  "reminderTelegramToken",
  "reminderWhatsappToken",
  "backupTelegramBotToken",
  "session",
  "sessions",
  "tokenHash",
  "apiKey",
  "apiKeyHash",
  "keyHash",
  "recoveryCodes",
  "recoveryCodeHashes",
  "totpSecret",
  "resetCodeHash",
];

/** Рекурсивно удаляет секретные поля из объекта бэкапа. */
export function sanitizeBackup<T>(value: T): T {
  const walk = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object" && !(v instanceof Date)) {
      const out: Record<string, unknown> = {};
      for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
        if (BACKUP_FORBIDDEN_KEYS.includes(k)) continue;
        out[k] = walk(val);
      }
      return out;
    }
    return v;
  };
  return walk(value) as T;
}

export interface BackupActor { id: string; name: string | null; email: string | null }

export async function buildOrgBackup(orgId: string, actor?: BackupActor | null) {
  const [org, users, tariffs, clients, contracts, payments, cashboxes, cashTransactions, investors, suppliers, products, applications, contactLogs, reminders, expenseCategories, salaryAccruals, blacklistEntries] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true, name: true, phone: true, email: true, code: true, contractPrefix: true, nextContractNumber: true,
        roundTo: true, plan: true, subscriptionStatus: true, remindersEnabled: true, reminderDaysBefore: true,
        reminderOnDueDay: true, overdueReminderEveryDays: true, reminderHourFrom: true, reminderHourTo: true,
        requisites: true, scoringMinIncomeRatio: true, investorMode: true, investorDefaultShareBp: true, createdAt: true,
      },
    }),
    prisma.user.findMany({
      where: { orgId },
      select: { id: true, name: true, email: true, phone: true, role: true, seeAllClients: true, canDelete: true, monthlySalary: true, active: true, createdAt: true },
    }),
    prisma.tariff.findMany({ where: { orgId } }),
    prisma.client.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.contract.findMany({ where: { orgId }, include: { schedule: { orderBy: { index: "asc" } }, fundings: true }, orderBy: { number: "asc" } }),
    prisma.payment.findMany({ where: { orgId }, orderBy: { date: "asc" } }),
    prisma.cashbox.findMany({ where: { orgId } }),
    prisma.cashTransaction.findMany({ where: { orgId }, orderBy: { date: "asc" } }),
    prisma.investor.findMany({ where: { orgId } }),
    prisma.supplier.findMany({ where: { orgId } }),
    prisma.product.findMany({ where: { orgId } }),
    prisma.application.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.contactLog.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.reminder.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.expenseCategory.findMany({ where: { orgId } }),
    prisma.salaryAccrual.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.blacklistEntry.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
  ]);
  const counts = {
    users: users.length, clients: clients.length, contracts: contracts.length, payments: payments.length,
    cashboxes: cashboxes.length, investors: investors.length, products: products.length, applications: applications.length,
  };
  const snapshot = sanitizeBackup({
    app: "ГораСчёт", version: 1, exportedAt: new Date().toISOString(),
    exportedBy: actor ? { id: actor.id, name: actor.name, email: actor.email } : { id: null, name: "Автобэкап", email: null },
    counts, organization: org, users, tariffs, clients, contracts, payments, cashboxes, cashTransactions, investors,
    suppliers, products, applications, contactLogs, reminders, expenseCategories, salaryAccruals, blacklistEntries,
  });
  return { snapshot, counts, orgName: org?.name ?? "Компания", orgCode: org?.code ?? null };
}

const MSK_TZ = "Europe/Moscow";
/** Порог сжатия бэкапа в .gz (10 МБ). */
export const BACKUP_GZIP_THRESHOLD_BYTES = 10 * 1024 * 1024;
/** Максимальный размер файла для отправки в Telegram Bot API (49 МБ < лимит 50 МБ). */
export const BACKUP_TELEGRAM_MAX_BYTES = 49 * 1024 * 1024;

/** Если размер бэкапа превышает порог, сжимает его в gzip (.gz). */
export function maybeCompressBackup(
  buf: Buffer,
  filename: string,
  mime: string,
  thresholdBytes = BACKUP_GZIP_THRESHOLD_BYTES,
): { buf: Buffer; filename: string; mime: string; compressed: boolean } {
  if (buf.length > thresholdBytes) {
    return {
      buf: gzipSync(buf),
      filename: filename + ".gz",
      mime: "application/gzip",
      compressed: true,
    };
  }
  return { buf, filename, mime, compressed: false };
}
function mskParts(d: Date) {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: MSK_TZ, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short", hour12: false }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { date: g("year") + "-" + g("month") + "-" + g("day"), hour: Number(g("hour")) % 24, minute: g("minute"), weekday: g("weekday") };
}
export function mskDateKey(d: Date): string { return mskParts(d).date; }

export interface BackupScheduleOrg {
  backupTelegramEnabled: boolean;
  backupTelegramSchedule: string;
  backupTelegramHour: number;
  lastTelegramBackupAt: Date | null;
}

/** Нужно ли сейчас отправить автобэкап компании (по МСК). */
export function isOrgBackupDue(org: BackupScheduleOrg, now: Date = new Date()): boolean {
  if (!org.backupTelegramEnabled) return false;
  const schedule = org.backupTelegramSchedule;
  const last0 = org.lastTelegramBackupAt;
  if (schedule === "EVERY_6H" || schedule === "EVERY_12H") {
    if (!last0) return true;
    const h = schedule === "EVERY_6H" ? 6 : 12;
    return now.getTime() - last0.getTime() >= h * 3600_000 - 60_000;
  }
  if (schedule !== "DAILY" && schedule !== "WEEKLY") return false;
  const n = mskParts(now);
  if (n.hour < org.backupTelegramHour) return false;
  const last = org.lastTelegramBackupAt;
  if (last && mskDateKey(last) === n.date) return false;
  if (schedule === "DAILY") return true;
  if (n.weekday === "Mon") return true;
  return !!last && now.getTime() - last.getTime() >= 7 * 86400000;
}

export function sanitizeTelegramError(msg: string, token?: string | null): string {
  let s = msg;
  if (token) s = s.split(token).join("***");
  s = s.replace(/bot\d+:[A-Za-z0-9_-]+/g, "bot***");
  return s.slice(0, 300);
}

export type SendBackupResult =
  | { ok: true; sentAt: string; filename: string; files: string[]; stats: { clients: number; contracts: number; payments: number } }
  | { ok: false; error: string };

export async function sendOrgBackupToTelegram(orgId: string, actor?: BackupActor | null, formatsOverride?: BackupFormat[] | null): Promise<SendBackupResult> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, reminderTelegramToken: true, backupTelegramBotToken: true, backupTelegramChatId: true, backupTelegramFormats: true },
  });
  if (!org) return { ok: false, error: "Компания не найдена" };
  const token = (org.backupTelegramBotToken || org.reminderTelegramToken || "").trim();
  let chatId = (org.backupTelegramChatId || "").trim();
  if (!chatId) {
    const owner = await prisma.user.findFirst({ where: { orgId, role: "OWNER", active: true, telegramChatId: { not: null } }, orderBy: { createdAt: "asc" }, select: { telegramChatId: true } });
    chatId = (owner?.telegramChatId || "").trim();
  }
  const fail = async (error: string): Promise<SendBackupResult> => {
    const safe = sanitizeTelegramError(error, token);
    await prisma.organization.update({ where: { id: orgId }, data: { lastTelegramBackupError: safe } });
    return { ok: false, error: safe };
  };
  if (!token) return fail("Не указан токен Telegram-бота: заполните его в настройках бэкапа или подключите бота компании для напоминаний");
  if (!chatId) return fail("Не указан Chat ID для бэкапов в Telegram");
  try {
    const { snapshot, counts, orgName, orgCode } = await buildOrgBackup(orgId, actor);
    const now = new Date();
    const p = mskParts(now);
    const slug = String(orgCode || orgId).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 40) || orgId;
    const formats = formatsOverride && formatsOverride.length ? formatsOverride : parseBackupFormats(org.backupTelegramFormats);
    const files: string[] = [];
    for (const f of formats) {
      let buf: Buffer;
      let filename: string;
      let mime: string;
      if (f === "EXCEL") {
        buf = await buildOrgBackupExcelBuffer(snapshot);
        filename = "goraschet-backup-" + slug + "-" + p.date + ".xlsx";
        mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
      } else if (f === "1C") {
        buf = buildOrgBackup1cBuffer(snapshot);
        filename = "goraschet-backup-1c-" + slug + "-" + p.date + ".xml";
        mime = "application/xml";
      } else {
        buf = Buffer.from(JSON.stringify(snapshot, null, 2), "utf8");
        filename = "goraschet-backup-" + slug + "-" + p.date + ".json";
        mime = "application/json";
      }
      const packed = maybeCompressBackup(buf, filename, mime, BACKUP_GZIP_THRESHOLD_BYTES);
      buf = packed.buf; filename = packed.filename; mime = packed.mime;
      if (buf.length > BACKUP_TELEGRAM_MAX_BYTES) return fail("Бэкап (" + BACKUP_FORMAT_LABELS[f] + ") слишком большой для Telegram (больше 50 МБ)");
      const caption = "💾 Бэкап ГораСчёт · " + BACKUP_FORMAT_LABELS[f] + "\n" + orgName + "\n" + p.date + " " + String(p.hour).padStart(2, "0") + ":" + p.minute + " МСК\nКлиентов: " + counts.clients + ", договоров: " + counts.contracts + ", платежей: " + counts.payments;
      const sent = await telegramPostWithRetry(token, "sendDocument", () => {
        const fd = new FormData();
        fd.append("chat_id", chatId);
        fd.append("caption", caption);
        fd.append("document", new Blob([new Uint8Array(buf)], { type: mime }), filename);
        return { body: fd };
      });
      if (!sent.ok) return fail("Telegram (" + BACKUP_FORMAT_LABELS[f] + "): " + sent.error);
      files.push(filename);
    }
    const filename = files.join(", ");
    await prisma.organization.update({ where: { id: orgId }, data: { lastTelegramBackupAt: now, lastTelegramBackupError: null } });
    return { ok: true, sentAt: now.toISOString(), filename, files, stats: { clients: counts.clients, contracts: counts.contracts, payments: counts.payments } };
  } catch (e) {
    return fail("Ошибка отправки: " + (e instanceof Error ? e.message : String(e)));
  }
}
