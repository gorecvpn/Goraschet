"use server";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { audit } from "@/lib/audit";
import { runReminders } from "@/lib/reminders";
import {
  recordManualReminderLog,
  runDuePaymentReminders,
  sendTelegramReminderMessage,
  type ReminderChannelCode,
  type ReminderKindCode,
} from "@/lib/paymentReminders";

/** Запуск автоматических Telegram-напоминаний компании вручную. */
export async function runAutoRemindersNow() {
  return act(
    "/reminders",
    async (u) => {
      const r = await runDuePaymentReminders({ orgId: u.orgId });
      await audit(u, "reminder.send", "organization", u.orgId, {
        channel: "TELEGRAM_AUTO",
        ...r,
      });
      const summary =
        "Проверено платежей: " +
        r.checked +
        ", отправлено в Telegram: " +
        r.sent +
        (r.skipped ? ", уже отправлены ранее: " + r.skipped : "") +
        (r.failed ? ", ошибок: " + r.failed : "");
      return "/reminders?ok=" + encodeURIComponent(summary);
    },
    { roles: ["OWNER", "MANAGER"], ok: "Готово" }
  );
}

/** Отправка вежливого напоминания через Telegram-бота компании по одному клику. */
export async function sendBotReminderAction(input: {
  contractId: string;
  paymentId: string;
  clientId: string;
  kind: ReminderKindCode;
  messageText: string;
}): Promise<{ ok: boolean; message: string }> {
  try {
    const u = await requireUser(["OWNER", "MANAGER"]);
    const token = u.org.reminderTelegramToken?.trim() ?? "";
    if (!token) {
      return { ok: false, message: "Сначала укажите токен Telegram-бота в настройках компании" };
    }

    const contract = await prisma.contract.findFirst({
      where: { id: input.contractId, ...contractScope(u) },
      include: { client: { select: { id: true, fullName: true, telegramChatId: true } } },
    });
    if (!contract) return { ok: false, message: "Договор не найден" };

    const chatId = contract.client.telegramChatId?.trim() ?? "";
    if (!chatId) {
      return { ok: false, message: "У клиента не указан Telegram Chat ID в карточке" };
    }

    const text = input.messageText.trim();
    if (!text) return { ok: false, message: "Пустой текст напоминания" };

    const res = await sendTelegramReminderMessage(token, chatId, text);
    await recordManualReminderLog({
      orgId: u.orgId,
      contractId: contract.id,
      paymentId: input.paymentId,
      clientId: contract.client.id,
      channel: "TELEGRAM_AUTO",
      kind: input.kind,
      messageText: text,
      status: res.ok ? "SENT" : "FAILED",
      errorText: res.error ?? null,
    });
    await audit(u, "reminder.send", "contract", contract.id, {
      channel: "TELEGRAM_AUTO",
      kind: input.kind,
      ok: res.ok,
    });

    revalidatePath("/reminders");
    revalidatePath("/contracts/" + contract.id);

    if (!res.ok) {
      return { ok: false, message: "Ошибка Telegram: " + (res.error ?? "неизвестная ошибка") };
    }
    return { ok: true, message: "Отправлено клиенту в Telegram" };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : "Не удалось отправить напоминание",
    };
  }
}

/** Лёгкая фиксация ручного напоминания (WhatsApp / Telegram / Копирование) в журнале. */
export async function logManualReminderAction(input: {
  contractId: string;
  paymentId: string;
  clientId: string;
  channel: Extract<ReminderChannelCode, "WHATSAPP_MANUAL" | "TELEGRAM_MANUAL" | "SMS_COPY">;
  kind: ReminderKindCode;
  messageText: string;
}): Promise<{ ok: boolean }> {
  try {
    const u = await requireUser(["OWNER", "MANAGER"]);
    const contract = await prisma.contract.findFirst({
      where: { id: input.contractId, ...contractScope(u) },
      select: { id: true, clientId: true },
    });
    if (!contract) return { ok: false };

    await recordManualReminderLog({
      orgId: u.orgId,
      contractId: contract.id,
      paymentId: input.paymentId,
      clientId: contract.clientId,
      channel: input.channel,
      kind: input.kind,
      messageText: input.messageText.trim(),
      status: "SENT",
    });
    await audit(u, "reminder.send", "contract", contract.id, {
      channel: input.channel,
      kind: input.kind,
    });
    revalidatePath("/reminders");
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

// Совместимость со старыми действиями
export async function runNow() {
  return act(
    "/reminders",
    async (u) => {
      const r = await runReminders({ orgId: u.orgId });
      await audit(u, "reminder.send", "organization", u.orgId, { run: true, created: r.created });
      if (r.skipped.length && !r.created) throw new Error(r.skipped.join("; "));
      return (
        "/reminders?ok=" +
        encodeURIComponent(
          "Создано напоминаний: " +
            r.created +
            (r.sent ? ", отправлено: " + r.sent : "") +
            (r.links ? ", ссылок к отправке: " + r.links : "")
        )
      );
    },
    { roles: ["OWNER", "MANAGER"], ok: "Готово" }
  );
}

export async function openLink(id: string) {
  const u = await requireUser(["OWNER", "MANAGER"]);
  const r = await prisma.reminder.findFirstOrThrow({ where: { id, orgId: u.orgId, contract: contractScope(u) } });
  await prisma.reminder.update({ where: { id: r.id }, data: { status: "SENT" } });
  await audit(u, "reminder.send", "contract", r.contractId, { reminder: r.id });
  redirect(r.link ?? "/reminders");
}

export async function skipReminder(id: string) {
  return act(
    "/reminders",
    async (u) => {
      await prisma.reminder.updateMany({ where: { id, orgId: u.orgId, contract: contractScope(u) }, data: { status: "SKIPPED" } });
    },
    { roles: ["OWNER", "MANAGER"], ok: "Пропущено" }
  );
}
