import { prisma } from "./db";
import { audit } from "./audit";
import { overdueInfo } from "./money";
import { formatDate, todayDate } from "./dates";
import { formatRubPlain, mskDateString } from "./remindersPure";
import { telegramPostWithRetry } from "./telegramApi";

export const DEFAULT_DIGEST_HOUR_MSK = 9;

export interface MorningDigestStats {
  orgName: string;
  dateLabel: string;
  newApplications: number;
  overdueContracts: number;
  overdueAmount: number;
  dueTodayCount: number;
  dueTodayAmount: number;
  pendingReminders: number;
}

export interface MorningDigestRunResult {
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
}

/** Возвращает текущий час (0..23) в часовом поясе Europe/Moscow. */
export function mskHour(d: Date = new Date()): number {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Moscow",
    hour: "2-digit",
    hour12: false,
  }).formatToParts(d);
  return Number(parts.find((p) => p.type === "hour")?.value ?? "0") % 24;
}

/** Проверяет, пора ли отправлять утренний дайджест (>= 09:00 МСК и ещё не отправлялся сегодня). */
export function isMorningDigestDue(now: Date, alreadySentToday: boolean, minHourMsk = DEFAULT_DIGEST_HOUR_MSK): boolean {
  if (alreadySentToday) return false;
  return mskHour(now) >= minHourMsk;
}

/** Начало текущих суток по МСК в UTC (для дедупликации по AuditLog). */
export function startOfTodayMskUtc(now: Date = new Date()): Date {
  const iso = mskDateString(now);
  return new Date(iso + "T00:00:00+03:00");
}

/** Форматирует вежливый утренний дайджест для владельца компании в Telegram. */
export function formatMorningDigestMessage(stats: MorningDigestStats): string {
  const attentionTotal =
    stats.newApplications + stats.overdueContracts + stats.dueTodayCount + stats.pendingReminders;

  const lines = [
    `☀️ Утренний дайджест ГораСчёт · ${stats.dateLabel}`,
    `Компания: ${stats.orgName}`,
    "",
    `• Новые заявки: ${stats.newApplications}`,
    stats.overdueContracts > 0
      ? `• Просроченные договоры: ${stats.overdueContracts} (на сумму ${formatRubPlain(stats.overdueAmount)} ₽)`
      : "• Просроченные договоры: 0",
    stats.dueTodayCount > 0
      ? `• Ожидается платежей сегодня: ${stats.dueTodayCount} (на сумму ${formatRubPlain(stats.dueTodayAmount)} ₽)`
      : "• Ожидается платежей сегодня: 0",
    `• Напоминания, требующие внимания: ${stats.pendingReminders}`,
    "",
    attentionTotal === 0
      ? "Всё спокойно — срочных задач на сегодня нет. Хорошего дня!"
      : "Хорошего и продуктивного дня!",
  ];

  return lines.join("\n");
}

/** Собирает уникальные Telegram Chat ID владельцев компании (или резервный chatId бэкапа). */
export function resolveDigestChatIds(
  ownerChatIds: (string | null | undefined)[],
  backupTelegramChatId?: string | null,
): string[] {
  const out = new Set<string>();
  for (const id of ownerChatIds) {
    const trimmed = id?.trim();
    if (trimmed) out.add(trimmed);
  }
  if (out.size === 0 && backupTelegramChatId?.trim()) {
    out.add(backupTelegramChatId.trim());
  }
  return [...out];
}

/**
 * Отправляет утренний дайджест в Telegram владельцам всех компаний с настроенным ботом.
 * Дедупликация: не чаще 1 раза в день по МСК (с 09:00 МСК), фиксируется в AuditLog.
 */
export async function runMorningDigest(opts?: {
  orgId?: string;
  force?: boolean;
  now?: Date;
}): Promise<MorningDigestRunResult> {
  const now = opts?.now ?? new Date();
  const force = Boolean(opts?.force);
  const result: MorningDigestRunResult = { checked: 0, sent: 0, skipped: 0, failed: 0 };

  if (!force && mskHour(now) < DEFAULT_DIGEST_HOUR_MSK) {
    return result;
  }

  const orgs = await prisma.organization.findMany({
    where: {
      ...(opts?.orgId ? { id: opts.orgId } : {}),
      OR: [
        { backupTelegramBotToken: { not: null } },
        { reminderTelegramToken: { not: null } },
      ],
    },
    select: {
      id: true,
      name: true,
      backupTelegramBotToken: true,
      reminderTelegramToken: true,
      backupTelegramChatId: true,
      users: {
        where: { role: "OWNER", active: true },
        select: { telegramChatId: true },
      },
    },
  });

  const today = todayDate();
  const todayStartMsk = startOfTodayMskUtc(now);
  const mskDay = mskDateString(now);
  const dateLabel = formatDate(today);

  for (const org of orgs) {
    const token = (org.backupTelegramBotToken || org.reminderTelegramToken || "").trim();
    const chatIds = resolveDigestChatIds(
      org.users.map((u) => u.telegramChatId),
      org.backupTelegramChatId,
    );
    if (!token || chatIds.length === 0) {
      result.skipped++;
      continue;
    }

    result.checked++;

    if (!force) {
      const existing = await prisma.auditLog.findFirst({
        where: {
          orgId: org.id,
          action: "digest.telegram_send",
          createdAt: { gte: todayStartMsk },
        },
        select: { id: true },
      });
      if (existing) {
        result.skipped++;
        continue;
      }
    }

    const [newApplications, activeContracts, pendingReminders] = await Promise.all([
      prisma.application.count({ where: { orgId: org.id, status: "NEW" } }),
      prisma.contract.findMany({
        where: { orgId: org.id, status: "ACTIVE" },
        select: {
          id: true,
          schedule: { select: { dueDate: true, amount: true, paidAmount: true } },
        },
      }),
      prisma.reminder.count({
        where: { orgId: org.id, status: "LINK", forDate: { lte: today } },
      }),
    ]);

    let overdueContracts = 0;
    let overdueAmount = 0;
    let dueTodayCount = 0;
    let dueTodayAmount = 0;
    const todayTime = today.getTime();

    for (const c of activeContracts) {
      const info = overdueInfo(c.schedule, today);
      if (info.overdueAmount > 0) {
        overdueContracts++;
        overdueAmount += info.overdueAmount;
      }
      for (const it of c.schedule) {
        const left = it.amount - it.paidAmount;
        if (left > 0 && it.dueDate.getTime() === todayTime) {
          dueTodayCount++;
          dueTodayAmount += left;
        }
      }
    }

    const text = formatMorningDigestMessage({
      orgName: org.name,
      dateLabel,
      newApplications,
      overdueContracts,
      overdueAmount,
      dueTodayCount,
      dueTodayAmount,
      pendingReminders,
    });

    let sentAny = false;
    let failedAny = false;
    for (const chatId of chatIds) {
      const res = await telegramPostWithRetry(
        token,
        "sendMessage",
        () => ({
          body: JSON.stringify({
            chat_id: chatId,
            text,
            disable_web_page_preview: true,
          }),
          headers: { "Content-Type": "application/json" },
        }),
      );
      if (res.ok) sentAny = true;
      else failedAny = true;
    }

    if (sentAny) {
      result.sent++;
      await audit({ orgId: org.id, id: null }, "digest.telegram_send", "organization", org.id, {
        date: mskDay,
        newApplications,
        overdueContracts,
        overdueAmount,
        dueTodayCount,
        dueTodayAmount,
        pendingReminders,
      });
    } else if (failedAny) {
      result.failed++;
    }
  }

  return result;
}
