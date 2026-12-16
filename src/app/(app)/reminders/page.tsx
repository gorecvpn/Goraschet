import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { PageHeader, Card, Table, Empty, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { getSender } from "@/lib/whatsapp";
import { REMINDER_KIND_LABEL } from "@/lib/reminders";
import { getPlan } from "@/lib/plans";
import { formatDateTime } from "@/lib/dates";
import { runNow, openLink, skipReminder } from "./actions";

export const metadata = { title: "Напоминания" };

export default async function RemindersPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const sender = getSender();
  const plan = getPlan(u.org.plan);
  const [pending, log] = await Promise.all([
    prisma.reminder.findMany({ where: { orgId: u.orgId, status: "LINK", contract: contractScope(u), createdAt: { gte: new Date(Date.now() - 3 * 86400000) } }, include: { contract: { include: { client: true } } }, orderBy: { createdAt: "desc" } }),
    prisma.reminder.findMany({ where: { orgId: u.orgId, contract: contractScope(u) }, include: { contract: { include: { client: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
  ]);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Напоминания в WhatsApp"
        subtitle={"Канал: " + sender.name + (sender.auto ? " — отправляются автоматически" : " — нажмите «Отправить», чтобы открыть WhatsApp с готовым текстом")}
        actions={<form action={runNow}><SubmitButton>Сформировать сейчас</SubmitButton></form>}
      />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <Card><div className="muted text-xs">Перед платежом</div><div className="font-medium">за {u.org.reminderBeforeDays} дн.</div></Card>
        <Card><div className="muted text-xs">О просрочке</div><div className="font-medium">не чаще раза в {u.org.overdueReminderEveryDays} дн., в пределах 230-ФЗ</div></Card>
        <Card><div className="muted text-xs">Время отправки</div><div className="font-medium">{u.org.reminderHourFrom}:00–{u.org.reminderHourTo}:00 · {u.org.remindersEnabled ? (plan.autoReminders ? "авто включено" : "тариф без авто") : "выключено"}</div></Card>
      </div>
      {u.role === "OWNER" && <p className="muted mb-4 text-sm">Тексты, дни и часы — в <Link href="/settings#reminders" className="link">настройках</Link>. Подключение провайдера — переменные WHATSAPP_PROVIDER в .env (см. README).</p>}
      <Card title={"К отправке (" + pending.length + ")"}>
        {pending.length === 0 ? <Empty>Нет сообщений, ожидающих отправки</Empty> : (
          <ul className="space-y-2">
            {pending.map((r) => (
              <li key={r.id} className="rounded-xl border border-slate-100 p-3 text-sm dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-2"><Badge tone={r.kind === "OVERDUE" ? "red" : "blue"}>{REMINDER_KIND_LABEL[r.kind]}</Badge><Link href={"/contracts/" + r.contractId} className="font-medium">{r.contract.client.fullName}</Link><span className="muted ml-auto text-xs">{formatDateTime(r.createdAt)}</span></div>
                <p className="muted mt-1">{r.text}</p>
                <div className="mt-2 flex gap-2">
                  <form action={openLink.bind(null, r.id)}><SubmitButton className="btn btn-sm">Отправить</SubmitButton></form>
                  <form action={skipReminder.bind(null, r.id)}><SubmitButton className="btn-sec btn-sm">Пропустить</SubmitButton></form>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <Card title="Журнал" className="mt-4">
        {log.length === 0 ? <Empty>Пусто</Empty> : (
          <Table>
            <thead><tr><th>Когда</th><th>Клиент</th><th>Тип</th><th>Статус</th></tr></thead>
            <tbody>{log.map((r) => (
              <tr key={r.id}>
                <td className="whitespace-nowrap">{formatDateTime(r.createdAt)}</td>
                <td>{r.contract.client.fullName}</td>
                <td>{REMINDER_KIND_LABEL[r.kind]}</td>
                <td>{r.status === "SENT" ? <Badge tone="green">отправлено</Badge> : r.status === "FAILED" ? <Badge tone="red">ошибка{r.error ? ": " + r.error : ""}</Badge> : r.status === "SKIPPED" ? <Badge>пропущено</Badge> : <Badge tone="amber">ждёт отправки</Badge>}</td>
              </tr>
            ))}</tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
