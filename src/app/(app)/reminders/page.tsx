import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, contractScope } from "@/lib/access";
import { PageHeader, Card, Empty, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { RemindersList, type ReminderRow } from "@/components/lists/RemindersList";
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

  const isRestrictedManager = u.role === "MANAGER" && !u.seeAllClients;
  const [contracts, scopedContractIds] = await Promise.all([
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
    isRestrictedManager
      ? prisma.contract.findMany({ where: contractScope(u), select: { id: true } }).then((list) => list.map((x) => x.id))
      : Promise.resolve(null),
  ]);

  const logs =
    scopedContractIds && scopedContractIds.length === 0
      ? []
      : await prisma.paymentReminderLog.findMany({
          where: {
            orgId: u.orgId,
            ...(scopedContractIds ? { contractId: { in: scopedContractIds } } : {}),
          },
          orderBy: { sentAt: "desc" },
          take: 50,
        });

  const dueItems = buildDueReminderItems({
    org: u.org,
    contracts,
    windowDays: 7,
  });

  const upcomingCount = dueItems.filter((i) => i.kind === "UPCOMING").length;
  const dueTodayCount = dueItems.filter((i) => i.kind === "DUE_TODAY").length;
  const overdueCount = dueItems.filter((i) => i.kind === "GENTLE_OVERDUE").length;
  const hasBotToken = Boolean(u.org.reminderTelegramToken?.trim());

  const clientIds = [...new Set(logs.map((l) => l.clientId))];
  const contractIds = [...new Set(logs.map((l) => l.contractId))];
  const [logClients, logContracts] = await Promise.all([
    clientIds.length
      ? prisma.client.findMany({
          where: { id: { in: clientIds }, ...clientScope(u) },
          select: { id: true, fullName: true },
        })
      : Promise.resolve([]),
    contractIds.length
      ? prisma.contract.findMany({
          where: { id: { in: contractIds }, ...contractScope(u) },
          select: { id: true, number: true, productName: true },
        })
      : Promise.resolve([]),
  ]);
  const clientMap = new Map(logClients.map((c) => [c.id, c]));
  const contractMap = new Map(logContracts.map((c) => [c.id, c]));

  const rows: ReminderRow[] = dueItems.map((item) => ({
    scheduleItemId: item.scheduleItemId,
    contractId: item.contractId,
    clientId: item.clientId,
    clientName: item.clientName,
    clientPhone: item.clientPhone,
    clientPhoneFmt: formatPhone(item.clientPhone),
    contractNumber: item.contractNumber,
    product: item.product,
    dueDateLabel: formatDate(item.dueDate),
    daysLabel: daysLabel(item.daysDiff),
    amountLeft: item.amountLeft,
    kind: item.kind,
    kindLabel: PAYMENT_REMINDER_KIND_LABEL[item.kind],
    messageText: item.messageText,
    waUrl: item.waUrl,
    tgUrl: item.tgUrl,
    canSendBot: item.canSendBot,
    needsTgChatId: hasBotToken && !item.clientTelegramChatId,
  }));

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

      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ближайшие 7 дней" value={upcomingCount} />
        <Stat label="Платёж сегодня" value={dueTodayCount} />
        <Stat label="Мягкие напоминания" value={overdueCount} tone={overdueCount ? "warn" : "default"} />
        <Stat
          label="Авто-Telegram"
          value={u.org.remindersEnabled && hasBotToken ? "Вкл." : "Выкл."}
          tone={u.org.remindersEnabled && hasBotToken ? "good" : "default"}
          hint={
            u.org.remindersEnabled && hasBotToken
              ? `за ${u.org.reminderDaysBefore} дн.${u.org.reminderOnDueDay ? " и в день" : ""}`
              : "бот не задан"
          }
        />
      </div>

      <RemindersList rows={rows} />

      <Card title="Журнал отправленных напоминаний">
        {logs.length === 0 ? (
          <Empty>Напоминания ещё не отправлялись</Empty>
        ) : (
          <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {logs.map((row) => {
              const cl = clientMap.get(row.clientId);
              const ct = contractMap.get(row.contractId);
              const chLabel =
                PAYMENT_REMINDER_CHANNEL_LABEL[row.channel as ReminderChannelCode] ?? row.channel;
              const kLabel =
                PAYMENT_REMINDER_KIND_LABEL[row.kind as ReminderKindCode] ?? row.kind;
              return (
                <li key={row.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {cl ? (
                        <Link href={"/clients/" + cl.id} className="link truncate text-sm font-medium">
                          {cl.fullName}
                        </Link>
                      ) : (
                        <span className="text-sm font-medium">—</span>
                      )}
                      <Badge tone={row.channel === "TELEGRAM_AUTO" ? "blue" : "slate"}>{chLabel}</Badge>
                    </div>
                    <div className="muted truncate text-xs">
                      {ct ? (
                        <Link href={"/contracts/" + ct.id} className="hover:underline">
                          {u.org.contractPrefix + ct.number} · {ct.productName}
                        </Link>
                      ) : (
                        "—"
                      )}
                      {" · "}
                      {kLabel}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div>
                      {row.status === "SENT" ? (
                        <Badge tone="green">отправлено</Badge>
                      ) : (
                        <Badge tone="red">ошибка{row.errorText ? ": " + row.errorText : ""}</Badge>
                      )}
                    </div>
                    <div className="muted mt-0.5 text-xs">{formatDateTime(row.sentAt)}</div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
