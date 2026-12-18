import "server-only";
import { prisma } from "./db";
import { canWrite } from "./subscription";
import { formatDate } from "./dates";
import {
  buildAutoReminderDedupeKey,
  buildManualReminderDedupeKey,
  buildTelegramPhoneUrl,
  buildWhatsAppUrl,
  clampReminderDaysBefore,
  classifyPaymentReminder,
  classifyPaymentWindow,
  daysUntilDueMsk,
  formatRubPlain,
  getClientDisplayName,
  mskDateString,
  pickReminderTemplate,
  renderReminderTemplate,
  type ReminderChannelCode,
  type ReminderKindCode,
} from "./remindersPure";

export * from "./remindersPure";

export interface PaymentReminderCronResult {
  checked: number;
  sent: number;
  skipped: number;
  failed: number;
}

export interface DueReminderItem {
  scheduleItemId: string;
  contractId: string;
  contractNumber: string;
  product: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  clientTelegramChatId: string | null;
  dueDate: Date;
  daysDiff: number;
  amountLeft: number;
  contractRemaining: number;
  kind: ReminderKindCode;
  messageText: string;
  waUrl: string;
  tgUrl: string;
  canSendBot: boolean;
}

const TELEGRAM_SEND_TIMEOUT_MS = 5000;

/** Отправляет сообщение через Telegram Bot API с таймаутом 5 секунд (токен никогда не логируется). */
export async function sendTelegramReminderMessage(
  botToken: string,
  chatId: string,
  text: string
): Promise<{ ok: boolean; error?: string }> {
  const token = botToken.trim();
  const chat = chatId.trim();
  if (!token) return { ok: false, error: "Не указан токен Telegram-бота компании" };
  if (!chat) return { ok: false, error: "У клиента не указан Telegram Chat ID" };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TELEGRAM_SEND_TIMEOUT_MS);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text,
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    const payload = (await res.json().catch(() => null)) as
      | { ok?: boolean; description?: string }
      | null;
    if (!res.ok || !payload?.ok) {
      return {
        ok: false,
        error: payload?.description || `HTTP ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err) {
    const msg =
      err instanceof Error && err.name === "AbortError"
        ? "Таймаут запроса к Telegram (5 сек)"
        : err instanceof Error
          ? err.message
          : "Сетевая ошибка при отправке в Telegram";
    return { ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

function buildMessageForScheduleItem(params: {
  org: {
    name: string;
    reminderTemplateUpcoming?: string | null;
    reminderTemplateDueToday?: string | null;
    reminderTemplateOverdue?: string | null;
  };
  clientFullName: string;
  product: string;
  amountLeft: number;
  contractRemaining: number;
  dueDate: Date;
  kind: ReminderKindCode;
}): string {
  const template = pickReminderTemplate(params.org, params.kind);
  return renderReminderTemplate(template, {
    client: getClientDisplayName(params.clientFullName),
    product: params.product,
    amount: formatRubPlain(params.amountLeft),
    date: formatDate(params.dueDate),
    remaining: formatRubPlain(params.contractRemaining),
    company: params.org.name,
  });
}

/**
 * Автоматическая рассылка вежливых халяльных напоминаний в Telegram.
 * Ищет активные компании с remindersEnabled=true и настроенным reminderTelegramToken,
 * проверяет неоплаченные платежи UPCOMING (за reminderDaysBefore дней) и DUE_TODAY,
 * дедуплицирует по PaymentReminderLog.dedupeKey и отправляет через Telegram Bot API.
 */
export async function runDuePaymentReminders(
  opts: { orgId?: string; now?: Date } = {}
): Promise<PaymentReminderCronResult> {
  const now = opts.now ?? new Date();
  const mskDateStr = mskDateString(now);
  const result: PaymentReminderCronResult = {
    checked: 0,
    sent: 0,
    skipped: 0,
    failed: 0,
  };

  const orgs = await prisma.organization.findMany({
    where: {
      remindersEnabled: true,
      reminderTelegramToken: { not: null },
      ...(opts.orgId ? { id: opts.orgId } : {}),
    },
    select: {
      id: true,
      name: true,
      subscriptionStatus: true,
      trialEndsAt: true,
      paidUntil: true,
      reminderDaysBefore: true,
      reminderOnDueDay: true,
      reminderTelegramToken: true,
      reminderTemplateUpcoming: true,
      reminderTemplateDueToday: true,
      reminderTemplateOverdue: true,
    },
  });

  for (const org of orgs) {
    const token = org.reminderTelegramToken?.trim() ?? "";
    if (!token) continue;
    if (!canWrite(org)) continue;

    const daysBefore = clampReminderDaysBefore(org.reminderDaysBefore);
    const contracts = await prisma.contract.findMany({
      where: {
        orgId: org.id,
        status: "ACTIVE",
        client: {
          telegramChatId: { not: null },
        },
      },
      include: {
        client: {
          select: {
            id: true,
            fullName: true,
            phone: true,
            telegramChatId: true,
          },
        },
        schedule: {
          orderBy: { dueDate: "asc" },
        },
      },
    });

    for (const contract of contracts) {
      const chatId = contract.client.telegramChatId?.trim() ?? "";
      if (!chatId) continue;

      const contractRemaining = contract.schedule.reduce(
        (sum, item) => sum + Math.max(0, item.amount - item.paidAmount),
        0
      );

      for (const item of contract.schedule) {
        const left = item.amount - item.paidAmount;
        if (left <= 0) continue;

        const kind = classifyPaymentReminder(
          item.dueDate,
          now,
          daysBefore,
          org.reminderOnDueDay
        );
        if (kind !== "UPCOMING" && kind !== "DUE_TODAY") continue;

        result.checked++;
        const dedupeKey = buildAutoReminderDedupeKey(item.id, kind, mskDateStr);

        const existing = await prisma.paymentReminderLog.findUnique({
          where: { dedupeKey },
          select: { id: true },
        });
        if (existing) {
          result.skipped++;
          continue;
        }

        const messageText = buildMessageForScheduleItem({
          org,
          clientFullName: contract.client.fullName,
          product: contract.productName,
          amountLeft: left,
          contractRemaining,
          dueDate: item.dueDate,
          kind,
        });

        const sendRes = await sendTelegramReminderMessage(token, chatId, messageText);

        await prisma.paymentReminderLog.create({
          data: {
            orgId: org.id,
            contractId: contract.id,
            paymentId: item.id,
            clientId: contract.client.id,
            channel: "TELEGRAM_AUTO",
            kind,
            dedupeKey,
            messageText,
            status: sendRes.ok ? "SENT" : "FAILED",
            errorText: sendRes.error ?? null,
          },
        });

        if (sendRes.ok) {
          result.sent++;
        } else {
          result.failed++;
        }
      }
    }
  }

  return result;
}

/** Возвращает все неоплаченные платежи на ближайшие 7 дней + сегодня + просроченные (для /reminders). */
export function buildDueReminderItems(params: {
  org: {
    name: string;
    contractPrefix: string;
    reminderTelegramToken?: string | null;
    reminderTemplateUpcoming?: string | null;
    reminderTemplateDueToday?: string | null;
    reminderTemplateOverdue?: string | null;
  };
  contracts: Array<{
    id: string;
    number: number;
    productName: string;
    client: {
      id: string;
      fullName: string;
      phone: string;
      telegramChatId: string | null;
    };
    schedule: Array<{
      id: string;
      dueDate: Date;
      amount: number;
      paidAmount: number;
    }>;
  }>;
  now?: Date;
  windowDays?: number;
}): DueReminderItem[] {
  const now = params.now ?? new Date();
  const windowDays = params.windowDays ?? 7;
  const hasBotToken = Boolean(params.org.reminderTelegramToken?.trim());
  const items: DueReminderItem[] = [];

  for (const contract of params.contracts) {
    const contractRemaining = contract.schedule.reduce(
      (sum, it) => sum + Math.max(0, it.amount - it.paidAmount),
      0
    );

    for (const it of contract.schedule) {
      const amountLeft = it.amount - it.paidAmount;
      if (amountLeft <= 0) continue;

      const kind = classifyPaymentWindow(it.dueDate, now, windowDays);
      if (!kind) continue;

      const messageText = buildMessageForScheduleItem({
        org: params.org,
        clientFullName: contract.client.fullName,
        product: contract.productName,
        amountLeft,
        contractRemaining,
        dueDate: it.dueDate,
        kind,
      });

      items.push({
        scheduleItemId: it.id,
        contractId: contract.id,
        contractNumber: params.org.contractPrefix + contract.number,
        product: contract.productName,
        clientId: contract.client.id,
        clientName: contract.client.fullName,
        clientPhone: contract.client.phone,
        clientTelegramChatId: contract.client.telegramChatId?.trim() || null,
        dueDate: it.dueDate,
        daysDiff: daysUntilDueMsk(it.dueDate, now),
        amountLeft,
        contractRemaining,
        kind,
        messageText,
        waUrl: buildWhatsAppUrl(contract.client.phone, messageText),
        tgUrl: buildTelegramPhoneUrl(contract.client.phone, messageText),
        canSendBot: hasBotToken && Boolean(contract.client.telegramChatId?.trim()),
      });
    }
  }

  items.sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  return items;
}

/** Выбирает самый актуальный неоплаченный платёж договора для карточки «Напомнить клиенту о платеже». */
export function pickContractReminderItem(params: {
  org: {
    name: string;
    contractPrefix: string;
    reminderTelegramToken?: string | null;
    reminderTemplateUpcoming?: string | null;
    reminderTemplateDueToday?: string | null;
    reminderTemplateOverdue?: string | null;
  };
  contract: {
    id: string;
    number: number;
    productName: string;
    client: {
      id: string;
      fullName: string;
      phone: string;
      telegramChatId: string | null;
    };
    schedule: Array<{
      id: string;
      dueDate: Date;
      amount: number;
      paidAmount: number;
    }>;
  };
  now?: Date;
}): DueReminderItem | null {
  const now = params.now ?? new Date();
  const unpaid = params.contract.schedule
    .filter((it) => it.amount - it.paidAmount > 0)
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());
  const next = unpaid[0];
  if (!next) return null;

  const contractRemaining = unpaid.reduce((sum, it) => sum + (it.amount - it.paidAmount), 0);
  const diff = daysUntilDueMsk(next.dueDate, now);
  const kind: ReminderKindCode =
    diff < 0 ? "GENTLE_OVERDUE" : diff === 0 ? "DUE_TODAY" : "UPCOMING";
  const amountLeft = next.amount - next.paidAmount;

  const messageText = buildMessageForScheduleItem({
    org: params.org,
    clientFullName: params.contract.client.fullName,
    product: params.contract.productName,
    amountLeft,
    contractRemaining,
    dueDate: next.dueDate,
    kind,
  });

  const hasBotToken = Boolean(params.org.reminderTelegramToken?.trim());
  return {
    scheduleItemId: next.id,
    contractId: params.contract.id,
    contractNumber: params.org.contractPrefix + params.contract.number,
    product: params.contract.productName,
    clientId: params.contract.client.id,
    clientName: params.contract.client.fullName,
    clientPhone: params.contract.client.phone,
    clientTelegramChatId: params.contract.client.telegramChatId?.trim() || null,
    dueDate: next.dueDate,
    daysDiff: diff,
    amountLeft,
    contractRemaining,
    kind,
    messageText,
    waUrl: buildWhatsAppUrl(params.contract.client.phone, messageText),
    tgUrl: buildTelegramPhoneUrl(params.contract.client.phone, messageText),
    canSendBot: hasBotToken && Boolean(params.contract.client.telegramChatId?.trim()),
  };
}

/** Записывает ручную отправку (WhatsApp / Telegram / Копирование) в PaymentReminderLog. */
export async function recordManualReminderLog(params: {
  orgId: string;
  contractId: string;
  paymentId: string;
  clientId: string;
  channel: ReminderChannelCode;
  kind: ReminderKindCode;
  messageText: string;
  status?: "SENT" | "FAILED";
  errorText?: string | null;
}) {
  return prisma.paymentReminderLog.create({
    data: {
      orgId: params.orgId,
      contractId: params.contractId,
      paymentId: params.paymentId,
      clientId: params.clientId,
      channel: params.channel,
      kind: params.kind,
      dedupeKey: buildManualReminderDedupeKey(params.paymentId, params.channel),
      messageText: params.messageText,
      status: params.status ?? "SENT",
      errorText: params.errorText ?? null,
    },
  });
}
