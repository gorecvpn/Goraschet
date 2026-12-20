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
import { WhatsappSettingsCard } from "@/components/WhatsappSettingsCard";
import { PushNotificationsCard } from "@/components/pwa/PushNotificationsCard";
import { BiometricLockCard } from "@/components/pwa/BiometricLockCard";
import { SoundFeedbackCard } from "@/components/pwa/SoundFeedbackCard";
import { isEvolutionConfigured } from "@/lib/evolutionApi";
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
  normalizeWhatsappProvider,
} from "@/lib/remindersPure";
import type { Tariff } from "@prisma/client";
import {
  changeOwnPassword,
  deleteTariff,
  saveOrg,
  saveReminders,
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
        whatsappEnabled={org.reminderWhatsappEnabled}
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

      <WhatsappSettingsCard
        action={saveReminders}
        evolutionConfigured={isEvolutionConfigured()}
        initialEnabled={org.reminderWhatsappEnabled}
        initialProvider={normalizeWhatsappProvider(org.reminderWhatsappProvider)}
        initialUrl={org.reminderWhatsappUrl ?? ""}
        hasToken={Boolean(org.reminderWhatsappToken)}
        reminderDaysBefore={org.reminderDaysBefore}
        reminderOnDueDay={org.reminderOnDueDay}
        templateUpcoming={org.reminderTemplateUpcoming ?? DEFAULT_TEMPLATE_UPCOMING}
        templateDueToday={org.reminderTemplateDueToday ?? DEFAULT_TEMPLATE_DUE_TODAY}
        templateOverdue={org.reminderTemplateOverdue ?? DEFAULT_TEMPLATE_GENTLE_OVERDUE}
        templateVarsHint={REMINDER_TEMPLATE_VARS_HINT}
        overdueReminderEveryDays={org.overdueReminderEveryDays}
        reminderHourFrom={org.reminderHourFrom}
        reminderHourTo={org.reminderHourTo}
        requisitesText={org.requisites.join("\n---\n")}
        legacyTemplateBefore={org.templateBefore}
        legacyTemplateDue={org.templateDue}
        legacyTemplateOverdue={org.templateOverdue}
        telegramRemindersEnabled={org.remindersEnabled && Boolean(org.reminderTelegramToken)}
        maskedTelegramToken={org.reminderTelegramToken ? maskToken(org.reminderTelegramToken) : null}
      />

      <Card
        title="Резервное копирование базы в Telegram"
        actions={
          org.backupTelegramEnabled && org.backupTelegramSchedule !== "MANUAL" ? (
            <Badge tone="green">Автобэкап включён</Badge>
          ) : (
            <Badge tone="slate">Выключено</Badge>
          )
        }
      >
        <p className="muted mb-3 text-sm">
          Напоминания клиентам отправляются через WhatsApp выше. Резервные копии базы данных (JSON, Excel, 1C) отправляются себе в Telegram — управление расписанием и токеном находится во вкладке «Безопасность».
        </p>
        <Link href="/settings?tab=security" className="btn-sec btn-sm">
          Открыть настройки бэкапа в Telegram →
        </Link>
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

      <PushNotificationsCard />

      <BiometricLockCard userEmail={u.email} />

      <SoundFeedbackCard />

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
