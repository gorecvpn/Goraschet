import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentAdminSession, requirePlatformAdmin } from "@/lib/adminAuth";
import { buildOtpAuthUri } from "@/lib/totp";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { SubmitButton } from "@/components/SubmitButton";
import { ACTION_LABEL } from "@/lib/audit";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { formatLimitValue, getBillingPlans } from "@/lib/billing";
import { Modal } from "@/components/Modal";
import {
  adminAddBlacklistEntry,
  adminCancelTotpSetup,
  adminDeleteBlacklistEntry,
  adminDisableTotp,
  adminEnableTotp,
  adminRevokeOtherSessions,
  adminStartTotpSetup,
} from "../../actions";

export const metadata = { title: "Система, безопасность и аудит" };

export default async function AdminSystemPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const me = await requirePlatformAdmin();
  const currentSession = await getCurrentAdminSession();

  const q = (sp.q ?? "").trim();

  const [
    platformAdminsCount,
    mySessions,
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
    orgs,
    billingPlans,
    blacklistEntries,
    auditLogs,
  ] = await Promise.all([
    prisma.platformAdmin.count(),
    prisma.adminSession.findMany({
      where: { adminId: me.id, expiresAt: { gt: new Date() } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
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
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    getBillingPlans({ includeInactive: true }),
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
  const adminDomain = (process.env.ADMIN_DOMAIN ?? "").trim().toLowerCase();
  const pendingTotpUri = !me.totpEnabled && me.totpSecret ? buildOtpAuthUri(me.totpSecret, me.email, "GoraSchet") : null;
  const otherSessionsCount = mySessions.filter((s) => s.id !== currentSession?.sessionId).length;

  const dbStats: [string, number][] = [
    ["Админы платформы", platformAdminsCount],
    ["Компании", orgsCount],
    ["Сотрудники", usersCount],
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
        title="Система, безопасность и аудит"
        subtitle="2FA (Google Authenticator), активные сессии администратора, состояние сервисов, чёрный список и журнал событий"
      />

      {/* Security & 2FA Card */}
      <div id="security" className="scroll-mt-6">
        <Card
          title="Безопасность и 2FA (Google Authenticator)"
          actions={
            me.totpEnabled ? (
              <Badge tone="green">2FA активна (Google Authenticator)</Badge>
            ) : (
              <Badge tone="amber">2FA отключена</Badge>
            )
          }
        >
          <div className="space-y-5">
            {me.totpEnabled ? (
              <div className="rounded-2xl border border-emerald-300/60 bg-emerald-50/70 p-4 dark:border-emerald-500/25 dark:bg-emerald-950/35">
                <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                  Двухфакторная защита включена для {me.email}
                </div>
                <p className="muted mt-1 text-xs">
                  При каждом входе в панель управления требуется пароль и 6-значный код из Google Authenticator (защита от перебора: блокировка на 15 мин. после 5 ошибок).
                </p>
                <details className="mt-3">
                  <summary className="cursor-pointer text-xs font-semibold text-rose-700 hover:underline dark:text-rose-300">
                    Отключить 2FA
                  </summary>
                  <form action={adminDisableTotp} className="mt-3 grid max-w-md gap-2.5">
                    <label className="block text-xs">
                      <span className="muted">Текущий пароль *</span>
                      <input name="password" type="password" required autoComplete="current-password" className="input mt-1" />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Текущий 6-значный код из Google Authenticator *</span>
                      <input
                        name="totpCode"
                        type="text"
                        inputMode="numeric"
                        required
                        maxLength={9}
                        placeholder="000 000"
                        className="input mt-1 font-mono tracking-widest"
                      />
                    </label>
                    <div>
                      <SubmitButton className="btn-danger btn-sm">Подтвердить отключение 2FA</SubmitButton>
                    </div>
                  </form>
                </details>
              </div>
            ) : pendingTotpUri && me.totpSecret ? (
              <div className="rounded-2xl border border-sky-300/60 bg-sky-50/60 p-4 dark:border-sky-500/25 dark:bg-sky-950/30">
                <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                  Шаг 1. Отсканируйте QR-код в Google Authenticator (или другом TOTP-приложении)
                </div>
                <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start">
                  <QrCodeSvg value={pendingTotpUri} size={172} />
                  <div className="min-w-0 flex-1 space-y-3">
                    <div>
                      <div className="muted text-xs">Или введите секретный ключ вручную (Base32):</div>
                      <code className="mt-1 inline-block break-all rounded-xl border border-[#0f2d1e]/10 bg-white px-3 py-2 font-mono text-xs font-bold tracking-wider text-[#0d2118] dark:border-emerald-400/20 dark:bg-emerald-950/60 dark:text-emerald-200">
                        {me.totpSecret}
                      </code>
                    </div>
                    <form action={adminEnableTotp} className="space-y-2.5">
                      <label className="block max-w-xs text-xs">
                        <span className="muted font-semibold">Шаг 2. Введите 6-значный код для подтверждения *</span>
                        <input
                          name="totpCode"
                          type="text"
                          inputMode="numeric"
                          required
                          maxLength={9}
                          placeholder="000 000"
                          className="input mt-1 font-mono tracking-widest"
                        />
                      </label>
                      <div className="flex flex-wrap gap-2">
                        <SubmitButton className="btn btn-sm">Включить 2FA</SubmitButton>
                      </div>
                    </form>
                    <form action={adminCancelTotpSetup}>
                      <SubmitButton className="btn-sec btn-sm">Отмена</SubmitButton>
                    </form>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/60 bg-amber-50/60 p-4 dark:border-amber-500/25 dark:bg-amber-950/30">
                <div className="max-w-xl">
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    Рекомендуем включить 2FA через Google Authenticator
                  </div>
                  <p className="muted mt-0.5 text-xs">
                    Даже если пароль окажется скомпрометирован, без одноразового кода с вашего телефона войти в панель управления будет невозможно.
                  </p>
                </div>
                <form action={adminStartTotpSetup}>
                  <SubmitButton className="btn btn-sm">Настроить 2FA</SubmitButton>
                </form>
              </div>
            )}

            {/* Active Admin Sessions */}
            <div className="border-t border-[#0f2d1e]/[0.07] pt-4 dark:border-emerald-400/10">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    Активные сессии ({mySessions.length})
                  </div>
                  <div className="muted text-xs">Отдельные cookie-сессии для {me.email} (TTL 7 дней)</div>
                </div>
                {otherSessionsCount > 0 && (
                  <form action={adminRevokeOtherSessions}>
                    <SubmitButton className="btn-danger btn-sm">
                      Завершить все другие сессии ({otherSessionsCount})
                    </SubmitButton>
                  </form>
                )}
              </div>
              {mySessions.length === 0 ? (
                <Empty>Активных сессий нет</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <th>Сессия</th>
                      <th>IP</th>
                      <th>Устройство / браузер</th>
                      <th>Создана</th>
                      <th>Истекает</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mySessions.map((s) => {
                      const isCurrent = s.id === currentSession?.sessionId;
                      return (
                        <tr key={s.id}>
                          <td>
                            {isCurrent ? <Badge tone="green">Текущая</Badge> : <Badge tone="slate">Другая</Badge>}
                          </td>
                          <td className="font-mono text-xs">{s.ip || "—"}</td>
                          <td className="muted max-w-xs truncate text-xs" title={s.userAgent ?? ""}>
                            {s.userAgent || "—"}
                          </td>
                          <td className="muted whitespace-nowrap text-xs tabular-nums">{formatDateTime(s.createdAt)}</td>
                          <td className="muted whitespace-nowrap text-xs tabular-nums">{formatDateTime(s.expiresAt)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              )}
            </div>
          </div>
        </Card>
      </div>

      {/* Service Health */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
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
          label="Администраторы платформы"
          value={platformAdminsCount}
          hint="Отдельная таблица PlatformAdmin + AdminSession"
          tone="good"
          accent="lavender"
        />
        <Stat
          label="Отдельный домен админки"
          value={adminDomain ? adminDomain : "Не задан"}
          hint={
            adminDomain
              ? "ADMIN_DOMAIN задан: панель доступна только на этом домене, на основном сайте /admin отдаёт 404"
              : "ADMIN_DOMAIN не задан — панель доступна на основном домене по /admin"
          }
          tone={adminDomain ? "good" : "default"}
          accent="peach"
        />
      </div>

      {/* CSV exports */}
      <Card title="Выгрузка данных (CSV для Excel)">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ["companies", "Компании"],
              ["users", "Пользователи"],
              ["contracts", "Договоры"],
              ["deals", "Сделки Мурабаха"],
              ["people", "Физлица"],
              ["fees", "Комиссии"],
            ] as const
          ).map(([type, label]) => (
            <a key={type} href={"/api/admin/export/" + type} className="btn-sec btn-sm">
              ⇅ {label}
            </a>
          ))}
        </div>
      </Card>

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
      <Card title="Тарифные планы ГораСчёт" actions={<Link href="/admin/billing" className="btn-sec btn-sm">Редактировать тарифы →</Link>}>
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
            {billingPlans.map((pl) => (
              <tr key={pl.id} className={pl.active ? "" : "opacity-55"}>
                <td className="font-semibold">{pl.name}</td>
                <td className="tabular-nums font-medium">{pl.priceMonthlyRub.toLocaleString("ru-RU")} ₽</td>
                <td className="tabular-nums text-xs">{formatLimitValue(pl.maxContracts)}</td>
                <td className="tabular-nums text-xs">{formatLimitValue(pl.maxUsers)}</td>
                <td className="tabular-nums text-xs">{formatLimitValue(pl.maxCashboxes)}</td>
                <td className="tabular-nums text-xs">{formatLimitValue(pl.maxInvestors)}</td>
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
      <Card
        title={"Общий чёрный список (" + blacklistCount + ")"}
        actions={
          <Modal trigger="+ Добавить запись" title="Новая запись чёрного списка" triggerClass="btn btn-sm">
            <form action={adminAddBlacklistEntry} className="space-y-3">
              <label className="block text-xs">
                <span className="muted">Компания, от имени которой вносится запись *</span>
                <select name="orgId" required defaultValue="" className="input mt-1">
                  <option value="" disabled>
                    Выберите компанию
                  </option>
                  {orgs.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="block text-xs">
                <span className="muted">ФИО</span>
                <input name="fullName" className="input mt-1" />
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-xs">
                  <span className="muted">Телефон</span>
                  <input name="phone" className="input mt-1" />
                </label>
                <label className="text-xs">
                  <span className="muted">Паспорт</span>
                  <input name="passport" className="input mt-1" />
                </label>
              </div>
              <label className="block text-xs">
                <span className="muted">Причина *</span>
                <input name="reason" required className="input mt-1" />
              </label>
              <label className="block text-xs">
                <span className="muted">Сумма долга, ₽</span>
                <input name="amountDue" inputMode="decimal" className="input mt-1" />
              </label>
              <label className="flex items-center gap-2 text-xs">
                <input type="checkbox" name="consent" />
                Есть согласие клиента на передачу данных
              </label>
              <SubmitButton className="btn w-full">Добавить в чёрный список</SubmitButton>
            </form>
          </Modal>
        }
      >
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
              {auditLogs.map((a) => {
                const detailsObj = a.details && typeof a.details === "object" && !Array.isArray(a.details)
                  ? (a.details as Record<string, unknown>)
                  : null;
                const adminEmail = typeof detailsObj?.adminEmail === "string" ? detailsObj.adminEmail : null;
                return (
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
                      ) : adminEmail ? (
                        <>
                          Супер-админ <span className="muted">({adminEmail})</span>
                        </>
                      ) : (
                        <span className="muted">Система / Супер-админ</span>
                      )}
                    </td>
                    <td className="muted font-mono text-[11px]">{a.entity}</td>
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
