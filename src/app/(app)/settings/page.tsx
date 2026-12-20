import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Badge, Field } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { SectionTabs } from "@/components/SectionTabs";
import { NotificationSettingsPanel } from "@/components/NotificationSettingsPanel";
import { AccountRecoveryCard } from "@/components/AccountRecoveryCard";
import { RemindersRunCard } from "@/components/RemindersRunCard";
import { TelegramBackupCard } from "@/components/TelegramBackupCard";
import { ExcelImportCard } from "@/components/ExcelImportCard";
import { parseBackupFormats } from "@/lib/backupFormats";
import { formatDateTime } from "@/lib/dates";
import { formatBp } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { DEFAULT_TEMPLATE, TEMPLATE_VARS } from "@/lib/contractTemplate";
import {
  DEFAULT_TEMPLATE_DUE_TODAY,
  DEFAULT_TEMPLATE_GENTLE_OVERDUE,
  DEFAULT_TEMPLATE_UPCOMING,
  REMINDER_TEMPLATE_VARS_HINT,
} from "@/lib/remindersPure";
import type { Tariff } from "@prisma/client";
import {
  changeOwnPassword,
  deleteTariff,
  saveOrg,
  saveReminders,
  saveWhatsappReminders,
  saveTariff,
  saveTemplate,
} from "./actions";
import { disableBlacklist } from "../blacklist/actions";

export const metadata = { title: "Настройки" };

function maskToken(token: string): string {
  const t = token.trim();
  if (t.length <= 10) return "••••••";
  return t.slice(0, 6) + "…" + t.slice(-4);
}

function TariffFields({ t }: { t?: Tariff }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Название" className="sm:col-span-2"><input name="name" required defaultValue={t?.name} className="input" /></Field>
      <Field label="Срок от, мес."><input name="minMonths" type="number" min={1} required defaultValue={t?.minMonths ?? 1} className="input" /></Field>
      <Field label="Срок до, мес."><input name="maxMonths" type="number" min={1} required defaultValue={t?.maxMonths ?? 12} className="input" /></Field>
      <Field label="Наценка за весь срок, %"><input name="markup" required inputMode="decimal" defaultValue={t ? String(t.markupBp / 100) : ""} className="input" /></Field>
      <Field label="Считать от"><select name="base" defaultValue={t?.base ?? "REMAINDER"} className="input"><option value="REMAINDER">остатка после взноса</option><option value="PRICE">цены товара</option></select></Field>
      <Field label="Мин. первый взнос, % от цены"><input name="minDown" inputMode="decimal" defaultValue={t ? String(t.minDownBp / 100) : "0"} className="input" /></Field>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isDefault" defaultChecked={t?.isDefault} /> По умолчанию</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="allowOverride" defaultChecked={t?.allowOverride ?? true} /> Можно менять наценку при оформлении</label>
      {t && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="active" defaultChecked={t.active} /> Активен</label>}
      <div className="sm:col-span-2"><SubmitButton>Сохранить</SubmitButton></div>
    </div>
  );
}

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const [org, tariffs, activeSessions, clientsWithTelegram, recentReminderLogs] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: u.orgId } }),
    prisma.tariff.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { minMonths: "asc" }] }),
    prisma.session.count({ where: { userId: u.id, expiresAt: { gt: new Date() } } }),
    prisma.client.count({ where: { orgId: u.orgId, telegramChatId: { not: null } } }),
    prisma.paymentReminderLog.findMany({
      where: { orgId: u.orgId },
      orderBy: { sentAt: "desc" },
      take: 5,
      select: { id: true, channel: true, kind: true, status: true, errorText: true, sentAt: true },
    }),
  ]);

  const orgAndRequisitesContent = (
    <div className="space-y-4">
      <Card title="Компания" className="scroll-mt-20" actions={<span id="org" />}>
        <form action={saveOrg} className="grid gap-3 sm:grid-cols-2">
          <Field label="Название (в договорах и квитанциях)"><input name="name" required defaultValue={org.name} className="input" /></Field>
          <Field label="Телефон"><input name="phone" defaultValue={org.phone ? formatPhone(org.phone) : ""} className="input" /></Field>
          <Field label="E-mail"><input name="email" defaultValue={org.email ?? ""} className="input" /></Field>
          <Field label="Префикс номера договора"><input name="contractPrefix" defaultValue={org.contractPrefix} className="input" /></Field>
          <Field label="Округление платежей по умолчанию">
            <select name="roundTo" defaultValue={org.roundTo} className="input">
              <option value={1}>без округления</option>
              <option value={100}>до 1 ₽</option>
              <option value={1000}>до 10 ₽</option>
              <option value={10000}>до 100 ₽</option>
              <option value={100000}>до 1 000 ₽</option>
            </select>
          </Field>
          <Field label="Скоринг: доход должен быть больше платежа в N раз">
            <input name="scoringRatio" type="number" min={1} defaultValue={Math.round(org.scoringMinIncomeRatio / 100)} className="input" />
          </Field>
          <div className="sm:col-span-2">
            <SubmitButton>Сохранить</SubmitButton>
          </div>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
          <span>Общий чёрный список: {org.blacklistEnabled ? <Badge tone="green">подключён</Badge> : <Badge>не подключён</Badge>}</span>
          {org.blacklistEnabled ? (
            <form action={disableBlacklist}>
              <SubmitButton className="btn-sec btn-sm" confirm="Отключить общий чёрный список? Ваши записи перестанут быть видны другим.">Отключить</SubmitButton>
            </form>
          ) : (
            <Link href="/blacklist" className="btn-sec btn-sm">Подключить</Link>
          )}
        </div>
      </Card>

    </div>
  );

  const installmentTermsContent = (
    <div className="space-y-4">
      <Card
        title="Тарифы наценки"
        className="scroll-mt-20"
        actions={
          <div id="tariffs">
            <Modal trigger="+ Тариф" title="Новый тариф наценки">
              <form action={saveTariff.bind(null, null)}>
                <TariffFields />
              </form>
            </Modal>
          </div>
        }
      >
        <p className="muted mb-3 text-sm">
          Наценка Мурабаха фиксируется при оформлении договора. Проценты, штрафы и пени за просрочку не начисляются.
        </p>
        <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
          {tariffs.map((t) => (
            <li key={t.id} className={"flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between " + (t.active ? "" : "opacity-50")}>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium text-[#0d2118] dark:text-white">{t.name}</span>
                  {t.isDefault && <Badge tone="green">по умолчанию</Badge>}
                  {!t.active && <Badge tone="slate">неактивен</Badge>}
                </div>
                <div className="muted text-xs">
                  {t.minMonths}–{t.maxMonths} мес. · {formatBp(t.markupBp)} за срок · от {t.base === "PRICE" ? "цены" : "остатка"}
                  {t.minDownBp ? " · мин. взнос " + formatBp(t.minDownBp) : ""}
                </div>
              </div>
              <div className="flex shrink-0 flex-wrap gap-1.5">
                <Modal trigger="Изменить" title={t.name} triggerClass="btn-sec btn-sm">
                  <form action={saveTariff.bind(null, t.id)}>
                    <TariffFields t={t} />
                  </form>
                </Modal>
                <form action={deleteTariff.bind(null, t.id)}>
                  <SubmitButton
                    className="btn-danger btn-sm"
                    confirm={"Удалить тариф наценки «" + t.name + "»?"}
                  >
                    Удалить
                  </SubmitButton>
                </form>
              </div>
            </li>
          ))}
        </ul>
      </Card>

      <Card title="Шаблон печатного договора" className="scroll-mt-20" actions={<span id="template" />}>
        <form action={saveTemplate} className="space-y-3">
          <textarea name="template" rows={14} defaultValue={org.contractTemplate ?? DEFAULT_TEMPLATE} className="input font-mono text-xs" />
          <p className="muted text-xs">Переменные: {TEMPLATE_VARS.map(([k, v]) => k + " — " + v).join("; ")}.</p>
          <div className="flex flex-wrap gap-3">
            <SubmitButton>Сохранить шаблон</SubmitButton>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="reset" /> Вернуть встроенный
            </label>
          </div>
        </form>
      </Card>
    </div>
  );

  const remindersContent = (
    <div className="space-y-4">
      <RemindersRunCard
        remindersEnabled={org.remindersEnabled}
        hasTelegramToken={Boolean(org.reminderTelegramToken)}
        clientsWithTelegram={clientsWithTelegram}
        lastSentLabel={recentReminderLogs[0] ? formatDateTime(recentReminderLogs[0].sentAt) : null}
        recentLogs={recentReminderLogs.map((l) => ({
          id: l.id,
          channel: l.channel,
          kind: l.kind,
          status: l.status,
          errorText: l.errorText,
          sentAtLabel: formatDateTime(l.sentAt),
        }))}
      />
    <Card title="Автонапоминания клиентам о платежах" className="scroll-mt-20" actions={<span id="reminders" />}>
      <p className="muted mb-3 text-sm">
        Вежливые халяльные напоминания перед датой и в день планового платежа — без штрафов, пеней и давления.
        Отправка в WhatsApp и Telegram в 1 клик работает сразу, а с токеном Telegram-бота компании напоминания отправляются автоматически.
      </p>
      <form action={saveReminders} className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
          <input type="checkbox" name="enabled" defaultChecked={org.remindersEnabled} />
          Включить автонапоминания в Telegram
        </label>
        <Field label="За сколько дней напоминать (1–7)">
          <input name="reminderDaysBefore" type="number" min={1} max={7} defaultValue={org.reminderDaysBefore} className="input" />
        </Field>
        <div className="flex items-end pb-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="reminderOnDueDay" defaultChecked={org.reminderOnDueDay} />
            Напоминать в день платежа
          </label>
        </div>
        <Field
          label={
            org.reminderTelegramToken
              ? "Telegram Bot Token компании (сохранён: " + maskToken(org.reminderTelegramToken) + ")"
              : "Telegram Bot Token компании (необязательно)"
          }
          className="sm:col-span-2"
        >
          <input
            name="reminderTelegramToken"
            type="password"
            autoComplete="new-password"
            placeholder={
              org.reminderTelegramToken
                ? "Оставьте пустым, чтобы сохранить текущий токен"
                : "Вставьте токен от @BotFather, например 123456789:AA..."
            }
            className="input"
          />
          {org.reminderTelegramToken && (
            <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
              <input type="checkbox" name="clearTelegramToken" />
              Удалить сохранённый токен бота
            </label>
          )}
        </Field>
        <Field label="Шаблон перед платежом" className="sm:col-span-2">
          <textarea
            name="reminderTemplateUpcoming"
            rows={2}
            defaultValue={org.reminderTemplateUpcoming ?? DEFAULT_TEMPLATE_UPCOMING}
            className="input"
          />
        </Field>
        <Field label="Шаблон в день платежа" className="sm:col-span-2">
          <textarea
            name="reminderTemplateDueToday"
            rows={2}
            defaultValue={org.reminderTemplateDueToday ?? DEFAULT_TEMPLATE_DUE_TODAY}
            className="input"
          />
        </Field>
        <Field label="Шаблон мягкого напоминания (при задержке)" className="sm:col-span-2">
          <textarea
            name="reminderTemplateOverdue"
            rows={2}
            defaultValue={org.reminderTemplateOverdue ?? DEFAULT_TEMPLATE_GENTLE_OVERDUE}
            className="input"
          />
        </Field>
        <p className="muted text-xs sm:col-span-2">
          Доступные переменные: <code>{REMINDER_TEMPLATE_VARS_HINT}</code>. Рекомендуем сохранять вежливый, уважительный тон без угроз и упоминания пеней.
        </p>
        <details className="rounded-xl border border-slate-100 p-3 text-sm sm:col-span-2 dark:border-slate-800">
          <summary className="cursor-pointer font-medium">Дополнительно: расписание и реквизиты для WhatsApp</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="О задержке — не чаще раза в N дней">
              <input name="everyDays" type="number" min={1} defaultValue={org.overdueReminderEveryDays} className="input" />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="С (час)"><input name="hourFrom" type="number" min={8} max={21} defaultValue={org.reminderHourFrom} className="input" /></Field>
              <Field label="До (час)"><input name="hourTo" type="number" min={9} max={22} defaultValue={org.reminderHourTo} className="input" /></Field>
            </div>
            <Field label="Реквизиты для оплаты (разделяйте строкой ---)" className="sm:col-span-2">
              <textarea name="requisites" rows={3} defaultValue={org.requisites.join("\n---\n")} className="input" />
            </Field>
            <input type="hidden" name="templateBefore" value={org.templateBefore} />
            <input type="hidden" name="templateDue" value={org.templateDue} />
            <input type="hidden" name="templateOverdue" value={org.templateOverdue} />
          </div>
        </details>
        <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
          <SubmitButton>Сохранить напоминания</SubmitButton>
          <Link href="/reminders" className="btn-sec btn-sm">Перейти к напоминаниям</Link>
        </div>
      </form>
    </Card>

    <Card title="Автонапоминания в WhatsApp (230-ФЗ)" className="scroll-mt-20" actions={<span id="whatsapp" />}>
      <p className="muted mb-3 text-sm">
        Подключите официальный шлюз (Green-API или собственный HTTPS Webhook) для автоматических вежливых напоминаний.
        Для напоминаний о просрочке автоматически соблюдается 230-ФЗ: не чаще 2 раз в сутки и строго с 10:00 до 18:00 МСК.
      </p>
      <form action={saveWhatsappReminders} className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="reminderWhatsappEnabled" defaultChecked={org.reminderWhatsappEnabled} />
          Включить автонапоминания в WhatsApp
        </label>
        <Field label="Провайдер шлюза">
          <select name="reminderWhatsappProvider" defaultValue={org.reminderWhatsappProvider} className="input">
            <option value="NONE">Не подключён</option>
            <option value="GREEN_API">Green-API</option>
            <option value="WEBHOOK">Свой Webhook (HTTPS)</option>
          </select>
        </Field>
        <Field label="URL шлюза (только https://)">
          <input
            name="reminderWhatsappUrl"
            type="url"
            defaultValue={org.reminderWhatsappUrl ?? ""}
            placeholder="https://api.green-api.com/waInstance..."
            className="input"
          />
        </Field>
        <Field
          label={org.reminderWhatsappToken ? "Токен шлюза (сохранён)" : "Токен шлюза"}
          className="sm:col-span-2"
        >
          <input
            name="reminderWhatsappToken"
            type="password"
            autoComplete="new-password"
            placeholder={org.reminderWhatsappToken ? "Оставьте пустым, чтобы не менять токен" : "Вставьте секретный токен"}
            className="input"
          />
        </Field>
        {org.reminderWhatsappToken && (
          <label className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-2 dark:text-slate-300">
            <input type="checkbox" name="clearWhatsappToken" />
            Удалить сохранённый токен
          </label>
        )}
        <div className="sm:col-span-2">
          <SubmitButton>Сохранить WhatsApp</SubmitButton>
        </div>
      </form>
    </Card>
    </div>
  );

  const securityContent = (
    <div className="space-y-4">
      <Card title="Смена пароля" className="scroll-mt-20" actions={<span id="security" />}>
        <p className="muted mb-3 text-sm">
          Логин владельца: <b>{u.email}</b> · активных сессий: <b>{activeSessions}</b>.
        </p>
        <form action={changeOwnPassword} className="grid max-w-md gap-3">
          <Field label="Текущий пароль">
            <input name="currentPassword" type="password" required autoComplete="current-password" className="input" />
          </Field>
          <Field label="Новый пароль (от 8 символов)">
            <input name="newPassword" type="password" minLength={8} required autoComplete="new-password" className="input" />
          </Field>
          <Field label="Повторите новый пароль">
            <input name="confirmPassword" type="password" minLength={8} required autoComplete="new-password" className="input" />
          </Field>
          <div>
            <SubmitButton>Обновить пароль</SubmitButton>
          </div>
        </form>
      </Card>

      <AccountRecoveryCard
        initialRecoveryCount={u.recoveryCodeHashes.length}
        initialTelegramChatId={u.telegramChatId}
        hasOrgTelegramBot={Boolean(org.reminderTelegramToken)}
      />

      <Card
        title="Резервное копирование (бэкап)"
        actions={<Badge tone="green">Автобэкап активен</Badge>}
      >
        <p className="muted mb-3 text-sm">
          На сервере ежедневно создаётся автоматическая резервная копия PostgreSQL с хранением последних 14 дней. Вы также можете в любой момент скачать полный снимок данных вашей компании в JSON (без паролей и токенов).
        </p>
        <div className="flex flex-wrap gap-2">
          <a href="/api/export/backup" className="btn btn-sm">
            Скачать полный бэкап (JSON)
          </a>
          <Link href="/export" className="btn-sec btn-sm">
            Выгрузка в Excel и CSV →
          </Link>
        </div>
      </Card>

      <ExcelImportCard />

      <TelegramBackupCard
        enabled={org.backupTelegramEnabled}
        chatId={org.backupTelegramChatId ?? ""}
        schedule={org.backupTelegramSchedule}
        hour={org.backupTelegramHour}
        formats={parseBackupFormats(org.backupTelegramFormats)}
        hasBackupBotToken={Boolean(org.backupTelegramBotToken)}
        hasOrgBotToken={Boolean(org.reminderTelegramToken)}
        hasOwnerChatId={Boolean(u.telegramChatId)}
        lastSentLabel={org.lastTelegramBackupAt ? formatDateTime(org.lastTelegramBackupAt) : null}
        lastError={org.lastTelegramBackupError}
      />

      <Card title="Доступы и контроль">
        <p className="muted mb-3 text-sm">
          Управляйте ролями сотрудников (менеджер, кассир, взыскатель), их доступом к клиентам и правом удаления, а также просматривайте журнал действий.
        </p>
        <div className="flex flex-wrap gap-2">
          <Link href="/staff" className="btn-sec btn-sm">Сотрудники и права →</Link>
          <Link href="/audit" className="btn-sec btn-sm">Журнал действий →</Link>
        </div>
      </Card>
    </div>
  );

  return (
    <div className="space-y-4">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Настройки"
        subtitle="Компания, условия рассрочки, напоминания и безопасность"
        actions={
          <Link href="/staff" className="btn-sec btn-sm">
            Сотрудники и доступы →
          </Link>
        }
      />

      <SectionTabs
        ariaLabel="Разделы настроек компании"
        initialTab={sp.tab}
        defaultTab="org"
        hashAliases={{ requisites: "org", template: "tariffs" }}
        tabs={[
          { id: "org", label: "Компания", content: orgAndRequisitesContent },
          { id: "tariffs", label: "Условия рассрочки", badge: tariffs.length, content: installmentTermsContent },
          {
            id: "notifications",
            label: "Уведомления",
            content: (
              <NotificationSettingsPanel
                userId={u.id}
                orgId={u.orgId}
                canManageOrgReminders
                orgSummary={{
                  remindersEnabled: org.remindersEnabled,
                  reminderDaysBefore: org.reminderDaysBefore,
                  reminderOnDueDay: org.reminderOnDueDay,
                  hasTelegramToken: Boolean(org.reminderTelegramToken),
                }}
              />
            ),
          },
          { id: "reminders", label: "Напоминания", content: remindersContent },
          { id: "security", label: "Безопасность", content: securityContent },
        ]}
      />
    </div>
  );
}
