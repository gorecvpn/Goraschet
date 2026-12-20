import type { ReminderKind } from "@prisma/client";
import { prisma } from "./db";
import { getSender } from "./whatsapp";
import { overdueInfo, canSendDebtMessage, hourIn, formatRub } from "./money";
import { todayDate, addDays, formatDate, APP_TZ } from "./dates";
import { renderTemplate, waLink } from "./normalize";
import { buildReminderPushSummary, sendPushToOrg } from "./webPush";

export interface RunResult { created: number; sent: number; failed: number; links: number; skipped: string[] }

/**
 * Автонапоминания: за N дней до платежа, в день платежа и о просрочке.
 * Сообщения о просрочке — не чаще настроек организации и в рамках 230-ФЗ (2 в день, 4 в неделю, 16 в месяц)
 * и только в разрешённые часы.
 */
export async function runReminders(opts: { orgId?: string; now?: Date } = {}): Promise<RunResult> {
  const now = opts.now ?? new Date();
  const today = todayDate(APP_TZ, now);
  const hour = hourIn(APP_TZ, now);
  const sender = getSender();
  const res: RunResult = { created: 0, sent: 0, failed: 0, links: 0, skipped: [] };
  const orgs = await prisma.organization.findMany({ where: { remindersEnabled: true, ...(opts.orgId ? { id: opts.orgId } : {}) } });
  for (const org of orgs) {
    if (hour < org.reminderHourFrom || hour >= org.reminderHourTo) { res.skipped.push(org.name + ": вне разрешённого времени " + org.reminderHourFrom + ":00–" + org.reminderHourTo + ":00"); continue; }
    let reqIdx = org.requisitesIndex;
    let orgCreated = 0;
    let orgOverdue = 0;
    let orgDueToday = 0;
    let orgUpcoming = 0;
    const contracts = await prisma.contract.findMany({
      where: { orgId: org.id, status: "ACTIVE" },
      include: { client: true, schedule: true, reminders: { where: { createdAt: { gte: addDays(today, -31) } } } },
    });
    for (const c of contracts) {
      const info = overdueInfo(c.schedule, today);
      const jobs: { kind: ReminderKind; forDate: Date; tpl: string; amount: number; date: Date }[] = [];
      const before = addDays(today, org.reminderBeforeDays);
      for (const it of c.schedule) {
        const left = it.amount - it.paidAmount;
        if (left <= 0) continue;
        if (org.reminderBeforeDays > 0 && it.dueDate.getTime() === before.getTime()) jobs.push({ kind: "BEFORE_DUE", forDate: it.dueDate, tpl: org.templateBefore, amount: left, date: it.dueDate });
        if (it.dueDate.getTime() === today.getTime()) jobs.push({ kind: "DUE_TODAY", forDate: it.dueDate, tpl: org.templateDue, amount: left, date: it.dueDate });
      }
      if (info.overdueAmount > 0) {
        const debtMsgs = c.reminders.filter((r) => (r.kind === "OVERDUE" || r.kind === "MANUAL") && r.status !== "FAILED" && r.status !== "SKIPPED").map((r) => r.createdAt);
        const lastOverdue = c.reminders.filter((r) => r.kind === "OVERDUE").sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0];
        const due = !lastOverdue || lastOverdue.createdAt.getTime() <= now.getTime() - org.overdueReminderEveryDays * 86400000 + 3600000;
        if (due && canSendDebtMessage(debtMsgs, now)) jobs.push({ kind: "OVERDUE", forDate: today, tpl: org.templateOverdue, amount: info.overdueAmount, date: today });
      }
      for (const j of jobs) {
        if (c.reminders.some((r) => r.kind === j.kind && r.forDate.getTime() === j.forDate.getTime())) continue;
        const requisites = org.requisites.length ? org.requisites[reqIdx % org.requisites.length] : "";
        if (org.requisites.length) reqIdx++;
        const text = renderTemplate(j.tpl, {
          client: c.client.fullName.split(" ").slice(1).join(" ") || c.client.fullName,
          contract: org.contractPrefix + c.number,
          amount: formatRub(j.amount),
          date: formatDate(j.date),
          overdue: formatRub(info.overdueAmount),
          company: org.name,
          requisites,
        });
        const link = waLink(c.client.phone, text);
        let status: "SENT" | "FAILED" | "LINK" = "LINK";
        let error: string | null = null;
        if (sender.auto) {
          const r = await sender.send(c.client.phone, text);
          status = r.ok ? "SENT" : "FAILED";
          error = r.error ?? null;
        }
        await prisma.reminder.create({ data: { orgId: org.id, contractId: c.id, kind: j.kind, status, phone: c.client.phone, text, link, error, forDate: j.forDate } });
        res.created++;
        orgCreated++;
        if (j.kind === "OVERDUE") orgOverdue++;
        else if (j.kind === "DUE_TODAY") orgDueToday++;
        else if (j.kind === "BEFORE_DUE") orgUpcoming++;
        if (status === "SENT") res.sent++; else if (status === "FAILED") res.failed++; else res.links++;
      }
    }
    if (reqIdx !== org.requisitesIndex) await prisma.organization.update({ where: { id: org.id }, data: { requisitesIndex: reqIdx } });
    if (orgCreated > 0) {
      await sendPushToOrg(org.id, {
        title: "ГораСчёт: напоминания об оплатах",
        body: buildReminderPushSummary({
          total: orgCreated,
          overdue: orgOverdue,
          dueToday: orgDueToday,
          upcoming: orgUpcoming,
        }),
        url: "/debtors",
        tag: "goraschet-reminders",
      }).catch(() => {});
    }
  }
  return res;
}

export const REMINDER_KIND_LABEL = { BEFORE_DUE: "Перед платежом", DUE_TODAY: "В день платежа", OVERDUE: "О просрочке", MANUAL: "Вручную" } as const;
