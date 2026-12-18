import Link from "next/link";
import { prisma } from "@/lib/db";
import { getCurrentAdminSession, requirePlatformAdmin } from "@/lib/adminAuth";
import { buildOtpAuthUri } from "@/lib/totp";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SectionTabs } from "@/components/SectionTabs";
import { QrCodeSvg } from "@/components/QrCodeSvg";
import { SubmitButton } from "@/components/SubmitButton";
import { ACTION_LABEL } from "@/lib/audit";
import { extractAuditActor, formatAuditDetails } from "@/lib/auditFormat";
import { getBackupDirectoryStatus } from "@/lib/backups";
import { getTelegramAlertsConfig, TELEGRAM_ALERT_EVENTS } from "@/lib/telegramAlerts";
import { getFeatureFlagsWithMeta } from "@/lib/featureFlags";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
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
  adminSaveFeatureFlags,
  adminSaveTelegramAlerts,
  adminSendTestTelegramAlert,
  adminStartTotpSetup,
} from "../../actions";

export const metadata = { title: "Система, безопасность и аудит" };

export default async function AdminSystemPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const me = await requirePlatformAdmin();
  if (!hasAdminPermission(me.role, "system.manage")) {
    return <AdminForbidden role={me.role} section="Система и бэкапы" />;
  }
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
    backupStatus,
    telegramAlerts,
    featureFlagsMeta,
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
      take: 20,
    }),
    getBackupDirectoryStatus(),
    getTelegramAlertsConfig(),
    getFeatureFlagsWithMeta(),
  ]);
  const flags = featureFlagsMeta.flags;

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

            {/* Feature Flags & Maintenance Mode */}
      <SectionTabs
        ariaLabel="Разделы системы"
        initialTab={sp.tab}
        defaultTab="security"
        tabs={[
          {
            id: "security",
            label: "Безопасность и 2FA",
            badge: me.totpEnabled ? "2FA ✓" : "!",
            content: (
              <div className="space-y-5">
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

              </div>
            ),
          },
          {
            id: "flags",
            label: "Флаги и техработы",
            badge: flags.maintenanceMode ? "Техработы" : undefined,
            content: <div className="space-y-5">      <div id="flags" className="scroll-mt-6">
        <Card
          title="Переключатели функций и режим техработ"
          actions={
            flags.maintenanceMode ? (
              <Badge tone="red">РЕЖИМ ТЕХРАБОТ ВКЛЮЧЁН</Badge>
            ) : (
              <Badge tone="green">Платформа работает штатно</Badge>
            )
          }
        >
          <form action={adminSaveFeatureFlags} className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7fbf8] p-3.5 text-xs transition hover:border-emerald-500/30 dark:border-emerald-400/10 dark:bg-emerald-950/30">
                <input
                  type="checkbox"
                  name="registrationEnabled"
                  defaultChecked={flags.registrationEnabled}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#169b4e]"
                />
                <span>
                  <span className="block font-semibold text-[#0f241b] dark:text-white">
                    Регистрация новых компаний
                  </span>
                  <span className="muted mt-0.5 block text-[11px]">
                    Если выключить, форма /register покажет уведомление о паузе и заблокирует новые регистрации.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7fbf8] p-3.5 text-xs transition hover:border-emerald-500/30 dark:border-emerald-400/10 dark:bg-emerald-950/30">
                <input
                  type="checkbox"
                  name="exchangeEnabled"
                  defaultChecked={flags.exchangeEnabled}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#169b4e]"
                />
                <span>
                  <span className="block font-semibold text-[#0f241b] dark:text-white">
                    Биржа Мурабаха
                  </span>
                  <span className="muted mt-0.5 block text-[11px]">
                    Управляет разделом /exchange и созданием новых сделок Мурабаха.
                  </span>
                </span>
              </label>

              <label className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7fbf8] p-3.5 text-xs transition hover:border-emerald-500/30 dark:border-emerald-400/10 dark:bg-emerald-950/30">
                <input
                  type="checkbox"
                  name="meCabinetEnabled"
                  defaultChecked={flags.meCabinetEnabled}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#169b4e]"
                />
                <span>
                  <span className="block font-semibold text-[#0f241b] dark:text-white">
                    Кабинет покупателей и продавцов /me
                  </span>
                  <span className="muted mt-0.5 block text-[11px]">
                    При отключении /me временно недоступен для физлиц.
                  </span>
                </span>
              </label>
            </div>

            <div className="rounded-2xl border border-rose-300/70 bg-rose-50/75 p-4 dark:border-rose-500/30 dark:bg-rose-950/25">
              <label className="flex cursor-pointer items-start gap-2.5 text-xs">
                <input
                  type="checkbox"
                  name="maintenanceMode"
                  defaultChecked={flags.maintenanceMode}
                  className="mt-0.5 h-4 w-4 shrink-0 rounded accent-rose-600"
                />
                <span>
                  <span className="block text-sm font-bold text-rose-800 dark:text-rose-200">
                    Режим технических работ
                  </span>
                  <span className="mt-0.5 block text-xs text-rose-700/90 dark:text-rose-300/80">
                    Закрывает публичный сайт, вход/регистрацию, кабинет компаний и /me экраном «Идут техработы».
                    Админ-панель на отдельном домене продолжает работать даже в режиме техработ (а также вход как компания в режиме поддержки).
                  </span>
                </span>
              </label>

              <label className="mt-3 block text-xs">
                <span className="font-medium text-rose-900 dark:text-rose-200">
                  Сообщение на экране техработ
                </span>
                <textarea
                  name="maintenanceMessage"
                  rows={2}
                  maxLength={500}
                  defaultValue={flags.maintenanceMessage}
                  className="input mt-1 bg-white/90 dark:bg-slate-900/70"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <SubmitButton className="btn btn-sm">Сохранить переключатели</SubmitButton>
              {featureFlagsMeta.updatedAt && (
                <span className="muted text-[11px]">
                  Обновлено {formatDateTime(featureFlagsMeta.updatedAt)}
                  {featureFlagsMeta.updatedByAdminEmail ? " · " + featureFlagsMeta.updatedByAdminEmail : ""}
                </span>
              )}
            </div>
          </form>
        </Card>
      </div>
</div>,
          },
          {
            id: "alerts",
            label: "Telegram-алерты",
            badge: telegramAlerts.enabled ? "Вкл" : undefined,
            content: <div className="space-y-5">      <div id="alerts" className="scroll-mt-6">
        <Card
          title="Telegram-алерты администратору"
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {telegramAlerts.enabled ? (
                <Badge tone="green">Включены</Badge>
              ) : (
                <Badge tone="slate">Выключены</Badge>
              )}
              {telegramAlerts.maskedToken ? (
                <Badge tone="blue">Токен: {telegramAlerts.maskedToken}</Badge>
              ) : (
                <Badge tone="amber">Токен не задан</Badge>
              )}
            </div>
          }
        >
          <div className="space-y-4">
            <p className="muted text-xs leading-relaxed">
              Мгновенные уведомления в Telegram о важных событиях платформы ГораСчёт. Настройку можно заполнить в любой момент — пока токен и Chat ID не заданы или уведомления выключены, запросы не отправляются.
            </p>

            <form action={adminSaveTelegramAlerts} className="space-y-4">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#0f241b] dark:text-white">
                <input
                  type="checkbox"
                  name="enabled"
                  defaultChecked={telegramAlerts.enabled}
                  className="h-4 w-4 rounded accent-[#169b4e]"
                />
                <span>Включить Telegram-уведомления администратору</span>
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="label" htmlFor="tg-bot-token">
                    Bot Token (от @BotFather)
                  </label>
                  <input
                    id="tg-bot-token"
                    name="botToken"
                    type="password"
                    autoComplete="new-password"
                    placeholder={
                      telegramAlerts.maskedToken
                        ? "Сохранён: " + telegramAlerts.maskedToken
                        : "123456789:AAH..."
                    }
                    className="input font-mono text-xs"
                  />
                  <div className="muted mt-1 text-[11px]">
                    {telegramAlerts.hasStoredToken
                      ? "Оставьте пустым, чтобы не менять сохранённый токен."
                      : telegramAlerts.hasEnvToken
                        ? "Используется токен из переменной окружения ADMIN_TELEGRAM_BOT_TOKEN. Можно переопределить здесь."
                        : "Сохранённый токен скрыт и никогда не отображается в открытом виде."}
                  </div>
                  {telegramAlerts.hasStoredToken && (
                    <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-rose-700 dark:text-rose-300">
                      <input type="checkbox" name="clearToken" className="h-3.5 w-3.5 accent-rose-600" />
                      <span>Очистить сохранённый токен</span>
                    </label>
                  )}
                </div>

                <div>
                  <label className="label" htmlFor="tg-chat-id">
                    Chat ID (чат, группа или канал)
                  </label>
                  <input
                    id="tg-chat-id"
                    name="chatId"
                    defaultValue={telegramAlerts.chatId}
                    placeholder={
                      telegramAlerts.hasEnvChatId && !telegramAlerts.chatId
                        ? "Из env: " + telegramAlerts.effectiveChatId
                        : "-1001234567890 или 123456789"
                    }
                    className="input font-mono text-xs"
                  />
                  <div className="muted mt-1 text-[11px]">
                    Числовой ID личного чата, ID группы (<code className="font-mono">-100...</code>) или <code className="font-mono">@username</code> канала.
                  </div>
                </div>
              </div>

              <div>
                <div className="label mb-2">События для уведомлений</div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {TELEGRAM_ALERT_EVENTS.map((ev) => (
                    <label
                      key={ev.key}
                      className="flex cursor-pointer items-start gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7fbf8] p-3 text-xs transition hover:border-emerald-500/30 dark:border-emerald-400/10 dark:bg-emerald-950/30"
                    >
                      <input
                        type="checkbox"
                        name={"event_" + ev.key}
                        defaultChecked={telegramAlerts.events[ev.key]}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded accent-[#169b4e]"
                      />
                      <span>
                        <span className="block font-semibold text-[#0f241b] dark:text-white">{ev.label}</span>
                        <span className="muted mt-0.5 block text-[11px]">{ev.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <SubmitButton className="btn btn-sm">Сохранить настройки</SubmitButton>
                {telegramAlerts.updatedAt && (
                  <span className="muted text-[11px]">
                    Обновлено {formatDateTime(telegramAlerts.updatedAt)}
                    {telegramAlerts.updatedByAdminEmail ? " · " + telegramAlerts.updatedByAdminEmail : ""}
                  </span>
                )}
              </div>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0f2d1e]/[0.06] pt-3 dark:border-emerald-400/10">
              <span className="muted text-xs">
                Проверьте доставку после сохранения Bot Token и Chat ID:
              </span>
              <form action={adminSendTestTelegramAlert}>
                <SubmitButton className="btn-sec btn-sm">✉ Отправить тестовое сообщение</SubmitButton>
              </form>
            </div>
          </div>
        </Card>
      </div>
</div>,
          },
          {
            id: "backups",
            label: "Бэкапы и экспорт",
            badge: backupStatus.files.length || undefined,
            content: (
              <div className="space-y-5">
                      <div id="backups" className="scroll-mt-6">
        <Card
          title="Резервное копирование базы данных"
          actions={
            <a href="/api/admin/backup/download" className="btn btn-sm">
              ↓ Скачать резервную копию (.gz)
            </a>
          }
        >
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {backupStatus.available ? (
                <Badge tone="green">Каталог {backupStatus.dir} подключён</Badge>
              ) : (
                <Badge tone="amber">Каталог {backupStatus.dir} не смонтирован в контейнер приложения</Badge>
              )}
              <span className="muted">
                Ежедневные дампы PostgreSQL создаются контейнером <code className="font-mono">backup</code> и хранятся 14 дней.
              </span>
            </div>

            {backupStatus.available ? (
              backupStatus.files.length === 0 ? (
                <Empty>
                  Каталог <code className="font-mono">{backupStatus.dir}</code> доступен, но файлов резервных копий пока нет. Вы можете скачать снимок БД вручную кнопкой выше.
                </Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <th>Файл дампа</th>
                      <th>Размер</th>
                      <th>Создан (МСК)</th>
                      <th className="text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backupStatus.files.map((f) => (
                      <tr key={f.name}>
                        <td className="font-mono text-xs font-medium text-[#0f241b] dark:text-white">{f.name}</td>
                        <td className="muted whitespace-nowrap text-xs tabular-nums">{f.sizeFormatted}</td>
                        <td className="muted whitespace-nowrap text-xs tabular-nums">{formatDateTime(f.modifiedAt)}</td>
                        <td className="text-right">
                          <a
                            href={"/api/admin/backup/download?file=" + encodeURIComponent(f.name)}
                            className="btn-sec btn-sm"
                          >
                            ↓ Скачать
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )
            ) : (
              <div className="rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f7fbf8] p-4 text-xs leading-relaxed text-[#284237] dark:border-emerald-400/15 dark:bg-emerald-950/30 dark:text-emerald-100/85">
                <p className="font-semibold text-[#0f241b] dark:text-white">
                  Автоматические бэкапы работают в отдельном контейнере <code className="font-mono">backup</code>
                </p>
                <p className="mt-1">
                  Чтобы видеть список ежедневных <code className="font-mono">.sql.gz</code> дампов прямо здесь, добавьте в <code className="font-mono">docker-compose.yml</code> для сервиса <code className="font-mono">app</code> строку:
                </p>
                <pre className="mt-2 overflow-x-auto rounded-xl bg-[#0e241a] px-3 py-2 font-mono text-[11px] text-emerald-200">{`volumes:
  - ./backups:/backups:ro`}</pre>
                <p className="mt-2">
                  Кнопка <b>«Скачать резервную копию (.gz)»</b> выше уже работает сейчас: она формирует сжатый бэкап базы данных по запросу и фиксирует скачивание в журнале аудита.
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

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
              ["audit", "Журнал аудита"],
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

              </div>
            ),
          },
          {
            id: "audit",
            label: "Аудит и чёрный список",
            badge: blacklistCount || undefined,
            content: (
              <div id="audit" className="space-y-5">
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

      {/* Platform Audit Log Preview */}
      <Card
        title={"Последние события платформы (" + auditLogs.length + " из " + auditCount.toLocaleString("ru-RU") + ")"}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/audit" className="btn-sec btn-sm">
              ⇅ CSV
            </a>
            <Link href="/admin/audit" className="btn btn-sm">
              Открыть полный журнал аудита →
            </Link>
          </div>
        }
      >
        {auditLogs.length === 0 ? (
          <Empty>Событий пока нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Время (МСК)</th>
                <th>Кто выполнил</th>
                <th>Компания</th>
                <th>Действие</th>
                <th>Детали</th>
              </tr>
            </thead>
            <tbody>
              {auditLogs.map((a) => {
                const actorInfo = extractAuditActor(a);
                const detailsText = formatAuditDetails(a.details);
                return (
                  <tr key={a.id}>
                    <td className="muted whitespace-nowrap text-xs tabular-nums">{formatDateTime(a.createdAt)}</td>
                    <td className="text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {actorInfo.kind === "admin" ? (
                          <Badge tone="green">Платформа</Badge>
                        ) : actorInfo.kind === "company" ? (
                          <Badge tone="blue">Компания</Badge>
                        ) : (
                          <Badge tone="slate">Система</Badge>
                        )}
                        <span className="font-medium text-[#0f241b] dark:text-white">
                          {actorInfo.email ?? actorInfo.label}
                        </span>
                      </div>
                    </td>
                    <td>
                      <Link
                        href={"/admin/companies/" + a.org.id}
                        className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                      >
                        {a.org.name}
                      </Link>
                    </td>
                    <td className="text-xs font-semibold text-[#0f241b] dark:text-white">
                      {ACTION_LABEL[a.action] ?? a.action}
                    </td>
                    <td className="muted max-w-xs truncate text-xs" title={detailsText}>
                      {detailsText || a.entity}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}
