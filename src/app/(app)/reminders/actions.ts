"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { requireUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { runReminders } from "@/lib/reminders";

export async function runNow() {
  return act("/reminders", async (u) => {
    const r = await runReminders({ orgId: u.orgId });
    await audit(u, "reminder.send", "organization", u.orgId, { run: true, created: r.created });
    if (r.skipped.length && !r.created) throw new Error(r.skipped.join("; "));
    return "/reminders?ok=" + encodeURIComponent("Создано напоминаний: " + r.created + (r.sent ? ", отправлено: " + r.sent : "") + (r.links ? ", ссылок к отправке: " + r.links : ""));
  }, { roles: ["OWNER", "MANAGER"], ok: "Готово" });
}

/** Открыть WhatsApp по ссылке и отметить напоминание отправленным. */
export async function openLink(id: string) {
  const u = await requireUser(["OWNER", "MANAGER"]);
  const r = await prisma.reminder.findFirstOrThrow({ where: { id, orgId: u.orgId } });
  await prisma.reminder.update({ where: { id: r.id }, data: { status: "SENT" } });
  await audit(u, "reminder.send", "contract", r.contractId, { reminder: r.id });
  redirect(r.link ?? "/reminders");
}

export async function skipReminder(id: string) {
  return act("/reminders", async (u) => {
    await prisma.reminder.updateMany({ where: { id, orgId: u.orgId }, data: { status: "SKIPPED" } });
  }, { roles: ["OWNER", "MANAGER"], ok: "Пропущено" });
}
