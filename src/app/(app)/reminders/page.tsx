import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { PageHeader, Card, Table, Empty, Badge, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { ReminderActions } from "@/components/ReminderActions";
import {
  buildDueReminderItems,
  PAYMENT_REMINDER_CHANNEL_LABEL,
  PAYMENT_REMINDER_KIND_LABEL,
  type ReminderChannelCode,
  type ReminderKindCode,
} from "@/lib/paymentReminders";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { runAutoRemindersNow } from "./actions";

export const metadata = { title: "Напоминания о платежах" };

function kindTone(kind: ReminderKindCode): "amber" | "blue" | "slate" {
  if (kind === "GENTLE_OVERDUE") return "amber";
  if (kind === "DUE_TODAY") return "blue";
  return "slate";
}

function daysLabel(diff: number): string {
  if (diff < 0) return `просрочка ${Math.abs(diff)} дн.`;
  if (diff === 0) return "сегодня";
  if (diff === 1) return "завтра";
  return `через ${diff} дн.`;
}

export default async function RemindersPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);

  const [contracts, logs] = await Promise.all([
    prisma.contract.findMany({
      where: { orgId: u.orgId, status: "ACTIVE", ...contractScope(u) },
      include: {
        client: {
          select: { id: true, fullName: true, phone: true, telegramChatId: true },
        },
        schedule: {
          select: { id: true, dueDate: true, amount: true, paidAmount: true },
          orderBy: { dueDate: "asc" },
        },
      },
    }),
    prisma.paymentReminderLog.findMany({
      where: { orgId: u.orgId },
      orderBy: { sentAt: "desc" },
      take: 50,
    }),
  ]);

  const dueItems = buildDueReminderItems({
    org: u.org,
    contracts,
    windowDays: 7,
  });

  const upcomingCount = dueItems.filter((i) => i.kind === "UPCOMING").length;
  const dueTodayCount = dueItems.filter((i) => i.kind === "DUE_TODAY").length;
  const overdueCount = dueItems.filter((i) => i.kind === "GENTLE_OVERDUE").length;
  const hasBotToken = Boolean(u.org.reminderTelegramToken?.trim());

  // Справочники клиентов и договоров для журнала
  const clientIds = [...new Set(logs.map((l) => l.clientId))];
  const contractIds = [...new Set(logs.map((l) => l.contractId))];
  const [logClients, logContracts] = await Promise.all([
    clientIds.length
      ? prisma.client.findMany({
          where: { id: { in: clientIds }, orgId: u.orgId },
          select: { id: true, fullName: true },
        })
      : Promise.resolve([]),
    contractIds.length
      ? prisma.contract.findMany({
          where: { id: { in: contractIds }, orgId: u.orgId },
          select: { id: true, number: true, productName: true },
        })
      : Promise.resolve([]),
  ]);
  const clientMap = new Map(logClients.map((c) => [c.id, c]));
  const contractMap = new Map(logContracts.map((c) => [c.id, c]));

  return (
    <div className="space-y-4">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Напоминания о платежах"
        subtitle="Вежливые халяльные напоминания клиентам — без пеней, штрафов и давления. Отправка в 1 клик через WhatsApp, Telegram или автоматически через бота компании."
        actions={
          <div className="flex flex-wrap gap-2">
            {hasBotToken && u.org.remindersEnabled && (
              <form action={runAutoRemindersNow}>
                <SubmitButton>Запустить автонапоминания</SubmitButton>
              </form>
            )}
            {u.role === "OWNER" && (
              <Link href="/settings#reminders" className="btn-sec">
                Настройки и шаблоны
              </Link>
            )}
          </div>
        }
      />

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <div className="muted text-xs">Ближайшие 7 дней</div>
          <div className="mt-1 text-xl font-semibold">{upcomingCount}</div>
        </Card>
        <Card>
          <div className="muted text-xs">Платёж сегодня</div>
          <div className="mt-1 text-xl font-semibold text-blue-600 dark:text-blue-400">
            {dueTodayCount}
          </div>
        </Card>
        <Card>
          <div className="muted text-xs">Мягкие напоминания</div>
          <div className="mt-1 text-xl font-semibold text-amber-600 dark:text-amber-400">
            {overdueCount}
          </div>
        </Card>
        <Card>
          <div className="muted text-xs">Автонапоминания Telegram</div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-sm font-medium">
            {u.org.remindersEnabled && hasBotToken ? (
              <Badge tone="green">
                включены (за {u.org.reminderDaysBefore} дн.
                {u.org.reminderOnDueDay ? " и в день" : ""})
              </Badge>
            ) : (
              <Badge>выключены / бот не задан</Badge>
            )}
          </div>
        </Card>
      </div>

      <Card title={`Платежи для напоминания (${dueItems.length})`}>
        {dueItems.length === 0 ? (
          <Empty>
            На ближайшие 7 дней и среди прошедших дат нет неоплаченных платежей — всё оплачено вовремя.
          </Empty>
        ) : (
          <ul className="space-y-3">
            {dueItems.map((item) => (
              <li
                key={item.scheduleItemId}
                className="rounded-xl border border-slate-100 p-3.5 text-sm dark:border-slate-800"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={kindTone(item.kind)}>
                    {PAYMENT_REMINDER_KIND_LABEL[item.kind]}
                  </Badge>
                  <Link href={"/clients/" + item.clientId} className="font-semibold hover:underline">
                    {item.clientName}
                  </Link>
                  <span className="muted text-xs">{formatPhone(item.clientPhone)}</span>
                  <span className="muted">·</span>
                  <Link href={"/contracts/" + item.contractId} className="link text-xs">
                    {item.contractNumber} ({item.product})
                  </Link>
                  <span className="ml-auto flex items-center gap-2 text-xs">
                    <span className="muted">
                      {formatDate(item.dueDate)} ({daysLabel(item.daysDiff)})
                    </span>
                    <Money v={item.amountLeft} className="font-semibold text-sm" />
                  </span>
                </div>

                <p className="mt-2 rounded-lg bg-slate-50 p-2.5 text-xs leading-relaxed text-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                  {item.messageText}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <ReminderActions
                    contractId={item.contractId}
                    paymentId={item.scheduleItemId}
                    clientId={item.clientId}
                    kind={item.kind}
                    messageText={item.messageText}
                    waUrl={item.waUrl}
                    tgUrl={item.tgUrl}
                    canSendBot={item.canSendBot}
                  />
                  {hasBotToken && !item.clientTelegramChatId && (
                    <Link
                      href={"/clients/" + item.clientId}
                      className="muted text-xs hover:underline"
                    >
                      Укажите Telegram Chat ID клиента для отправки ботом
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Журнал отправленных напоминаний">
        {logs.length === 0 ? (
          <Empty>Напоминания ещё не отправлялись</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата и время</th>
                <th>Клиент</th>
                <th>Договор</th>
                <th>Канал</th>
                <th>Тип</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((row) => {
                const cl = clientMap.get(row.clientId);
                const ct = contractMap.get(row.contractId);
                const chLabel =
                  PAYMENT_REMINDER_CHANNEL_LABEL[row.channel as ReminderChannelCode] ?? row.channel;
                const kLabel =
                  PAYMENT_REMINDER_KIND_LABEL[row.kind as ReminderKindCode] ?? row.kind;
                return (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap">{formatDateTime(row.sentAt)}</td>
                    <td>
                      {cl ? (
                        <Link href={"/clients/" + cl.id} className="link">
                          {cl.fullName}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      {ct ? (
                        <Link href={"/contracts/" + ct.id} className="link">
                          {u.org.contractPrefix + ct.number} · {ct.productName}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td>
                      <Badge tone={row.channel === "TELEGRAM_AUTO" ? "blue" : "slate"}>
                        {chLabel}
                      </Badge>
                    </td>
                    <td>{kLabel}</td>
                    <td>
                      {row.status === "SENT" ? (
                        <Badge tone="green">отправлено</Badge>
                      ) : (
                        <Badge tone="red">
                          ошибка{row.errorText ? ": " + row.errorText : ""}
                        </Badge>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
