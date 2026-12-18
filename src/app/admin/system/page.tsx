import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { ACTION_LABEL } from "@/lib/audit";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { limitText, PLANS } from "@/lib/plans";
import { adminDeleteBlacklistEntry } from "../actions";

export const metadata = { title: "Система и аудит" };

export default async function AdminSystemPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  await requireSuperAdmin();

  const q = (sp.q ?? "").trim();

  const [
    orgsCount,
    usersCount,
    clientsCount,
    contractsCount,
    paymentsCount,
    applicationsCount,
    peopleCount,
    passportPhotosCount,
    dealsCount,
    offersCount,
    feesCount,
    investorsCount,
    cashboxesCount,
    cashTxCount,
    suppliersCount,
    productsCount,
    messagesCount,
    remindersCount,
    blacklistCount,
    auditCount,
    blacklistEntries,
    auditLogs,
  ] = await Promise.all([
    prisma.organization.count(),
    prisma.user.count(),
    prisma.client.count(),
    prisma.contract.count(),
    prisma.payment.count(),
    prisma.application.count(),
    prisma.personAccount.count(),
    prisma.personPassportPhoto.count(),
    prisma.p2pDeal.count(),
    prisma.p2pOffer.count(),
    prisma.platformFeeAccrual.count(),
    prisma.investor.count(),
    prisma.cashbox.count(),
    prisma.cashTransaction.count(),
    prisma.supplier.count(),
    prisma.product.count(),
    prisma.clientMessage.count(),
    prisma.reminder.count(),
    prisma.blacklistEntry.count(),
    prisma.auditLog.count(),
    prisma.blacklistEntry.findMany({
      include: { org: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 40,
    }),
    prisma.auditLog.findMany({
      where: q
        ? {
            OR: [
              { action: { contains: q, mode: "insensitive" } },
              { entity: { contains: q, mode: "insensitive" } },
              { org: { name: { contains: q, mode: "insensitive" } } },
              { user: { name: { contains: q, mode: "insensitive" } } },
            ],
          }
        : {},
      include: {
        org: { select: { id: true, name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    }),
  ]);

  const smsConfigured = Boolean(process.env.SMSRU_API_ID);
  const cronConfigured = Boolean(process.env.CRON_SECRET);
  const envAdminsCount = (process.env.SUPERADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean).length;

  const dbStats: [string, number][] = [
    ["Компании", orgsCount],
    ["Пользователи", usersCount],
    ["Клиенты", clientsCount],
    ["Договоры", contractsCount],
    ["Оплаты", paymentsCount],
    ["Заявки", applicationsCount],
    ["Физлица (Мурабаха)", peopleCount],
    ["Фото паспортов", passportPhotosCount],
    ["Сделки Мурабаха", dealsCount],
    ["Предложения компаний", offersCount],
    ["Начисления комиссий", feesCount],
    ["Инвесторы", investorsCount],
    ["Кассы", cashboxesCount],
    ["Операции касс", cashTxCount],
    ["Поставщики", suppliersCount],
    ["Товары", productsCount],
    ["Сообщения клиентов", messagesCount],
    ["Напоминания", remindersCount],
    ["Чёрный список", blacklistCount],
    ["Записи аудита", auditCount],
  ];

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Система и аудит"
        subtitle="Состояние сервисов, объём базы данных, тарифная сетка, общий чёрный список и журнал событий"
      />

      {/* Service Health */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat
          label="SMS.RU Callcheck (звонок)"
          value={smsConfigured ? "Подключён" : "Тестовый режим"}
          hint={smsConfigured ? "SMSRU_API_ID задан в окружении" : "SMSRU_API_ID не задан — используется mock"}
          tone={smsConfigured ? "good" : "warn"}
          accent="mint"
        />
        <Stat
          label="CRON напоминаний"
          value={cronConfigured ? "Защищён ключом" : "Без CRON_SECRET"}
          hint="/api/cron/reminders"
          tone={cronConfigured ? "good" : "warn"}
          accent="sky"
        />
        <Stat
          label="Супер-админы в ENV"
          value={envAdminsCount}
          hint="SUPERADMIN_EMAILS (дополнительно к БД)"
          accent="lavender"
        />
      </div>

      {/* DB Totals */}
      <Card title="Статистика базы данных">
        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:grid-cols-5">
          {dbStats.map(([label, val]) => (
            <div
              key={label}
              className="rounded-2xl border border-[#0f2d1e]/[0.06] bg-[#f7fbf8] px-3 py-2.5 dark:border-emerald-400/10 dark:bg-emerald-950/35"
            >
              <div className="muted text-[11px]">{label}</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums text-[#0f241b] dark:text-white">
                {val.toLocaleString("ru-RU")}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* Tariff Plans */}
      <Card title="Тарифные планы ГораСчёт">
        <Table>
          <thead>
            <tr>
              <th>Тариф</th>
              <th>Цена / мес.</th>
              <th>Договоры</th>
              <th>Сотрудники</th>
              <th>Кассы</th>
              <th>Инвесторы</th>
              <th>Опции</th>
            </tr>
          </thead>
          <tbody>
            {Object.values(PLANS).map((pl) => (
              <tr key={pl.id}>
                <td className="font-semibold">{pl.name}</td>
                <td className="tabular-nums font-medium">{pl.priceRub.toLocaleString("ru-RU")} ₽</td>
                <td className="tabular-nums text-xs">{limitText(pl.contracts)}</td>
                <td className="tabular-nums text-xs">{limitText(pl.staff)}</td>
                <td className="tabular-nums text-xs">{limitText(pl.cashboxes)}</td>
                <td className="tabular-nums text-xs">{limitText(pl.investors)}</td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {pl.storefront && <Badge tone="green">Витрина</Badge>}
                    {pl.api && <Badge tone="blue">API</Badge>}
                    {pl.autoReminders && <Badge tone="slate">Авто-напоминания</Badge>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      </Card>

      {/* Platform Blacklist */}
      <Card title={"Общий чёрный список (" + blacklistCount + ")"}>
        {blacklistEntries.length === 0 ? (
          <Empty>Записей в чёрном списке пока нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Компания</th>
                <th>ФИО / Телефон</th>
                <th>Причина</th>
                <th>Долг</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {blacklistEntries.map((b) => (
                <tr key={b.id}>
                  <td className="muted text-xs">{formatDate(b.createdAt)}</td>
                  <td>
                    <Link
                      href={"/admin/companies/" + b.org.id}
                      className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                    >
                      {b.org.name}
                    </Link>
                  </td>
                  <td className="text-xs">
                    <div className="font-semibold">{b.fullName || "—"}</div>
                    <div className="muted">{b.phone ? formatPhone(b.phone) : "—"}</div>
                  </td>
                  <td className="max-w-xs text-xs">{b.reason}</td>
                  <td>{b.amountDue ? <Money v={b.amountDue} /> : <span className="muted">—</span>}</td>
                  <td className="text-right">
                    <form action={adminDeleteBlacklistEntry.bind(null, b.id)}>
                      <SubmitButton className="btn-sec btn-sm">Удалить</SubmitButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Platform Audit Log */}
      <Card
        title={"Журнал событий платформы (последние " + auditLogs.length + " из " + auditCount + ")"}
        actions={
          <form className="flex gap-2">
            <input name="q" defaultValue={q} placeholder="Событие, компания, сотрудник..." className="input py-1.5 text-xs" />
            <button className="btn-sec btn-sm">Найти</button>
          </form>
        }
      >
        {auditLogs.length === 0 ? (
          <Empty>Событий по запросу не найдено</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Время</th>
                <th>Событие</th>
                <th>Компания</th>
                <th>Пользователь</th>
                <th>Объект</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((a) => (
                <tr key={a.id}>
                  <td className="muted whitespace-nowrap text-xs tabular-nums">{formatDateTime(a.createdAt)}</td>
                  <td className="text-xs font-semibold text-[#0f241b] dark:text-white">
                    {ACTION_LABEL[a.action] ?? a.action}
                  </td>
                  <td>
                    <Link
                      href={"/admin/companies/" + a.org.id}
                      className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                    >
                      {a.org.name}
                    </Link>
                  </td>
                  <td className="text-xs">
                    {a.user ? (
                      <>
                        {a.user.name} <span className="muted">({a.user.email})</span>
                      </>
                    ) : (
                      <span className="muted">Система / Супер-админ</span>
                    )}
                  </td>
                  <td className="muted font-mono text-[11px]">{a.entity}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
