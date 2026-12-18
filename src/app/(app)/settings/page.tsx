import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { SectionTabs } from "@/components/SectionTabs";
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
  saveRequisites,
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
      <Field label="Наценка, %"><input name="markup" required inputMode="decimal" defaultValue={t ? String(t.markupBp / 100) : ""} className="input" /></Field>
      <Field label="Ставка"><select name="period" defaultValue={t?.period ?? "TERM"} className="input"><option value="TERM">за весь срок</option><option value="MONTH">в месяц</option></select></Field>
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
  const [org, tariffs, activeSessions] = await Promise.all([
    prisma.organization.findUniqueOrThrow({ where: { id: u.orgId } }),
    prisma.tariff.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { minMonths: "asc" }] }),
    prisma.session.count({ where: { userId: u.id, expiresAt: { gt: new Date() } } }),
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

      <Card title="Реквизиты ИП / ООО для договоров" className="scroll-mt-20" actions={<span id="requisites" />}>
        <p className="muted mb-3 text-sm">
          Эти реквизиты автоматически подставляются в готовый PDF договор Мурабаха, график платежей и акт приёма-передачи товара.
        </p>
        <form action={saveRequisites} className="grid gap-3 sm:grid-cols-2">
          <Field label="Полное наименование (ИП / ООО)" className="sm:col-span-2">
            <input name="legalName" defaultValue={org.legalName ?? ""} placeholder="ИП Исмаилов Исмаил Исмаилович или ООО «ГораСчёт»" className="input" />
          </Field>
          <Field label="ИНН (10 или 12 цифр)">
            <input name="inn" inputMode="numeric" maxLength={12} defaultValue={org.inn ?? ""} placeholder="201400000000" className="input font-mono" />
          </Field>
          <Field label="КПП (9 цифр, для ООО)">
            <input name="kpp" inputMode="numeric" maxLength={9} defaultValue={org.kpp ?? ""} placeholder="201401001" className="input font-mono" />
          </Field>
          <Field label="ОГРН (13 цифр) / ОГРНИП (15 цифр)">
            <input name="ogrn" inputMode="numeric" maxLength={15} defaultValue={org.ogrn ?? ""} placeholder="320200000000001" className="input font-mono" />
          </Field>
          <Field label="Город заключения договора">
            <input name="contractCity" defaultValue={org.contractCity ?? ""} placeholder="Грозный" className="input" />
          </Field>
          <Field label="Юридический адрес" className="sm:col-span-2">
            <input name="legalAddress" defaultValue={org.legalAddress ?? ""} placeholder="364000, Чеченская Республика, г. Грозный, пр-т В.В. Путина, д. 1" className="input" />
          </Field>
          <Field label="Должность подписанта">
            <input name="signerTitle" defaultValue={org.signerTitle ?? ""} placeholder="Индивидуальный предприниматель" className="input" />
          </Field>
          <Field label="ФИО подписанта">
            <input name="signerName" defaultValue={org.signerName ?? ""} placeholder="Исмаилов Исмаил Исмаилович" className="input" />
          </Field>
          <Field label="Наименование банка">
            <input name="bankName" defaultValue={org.bankName ?? ""} placeholder="ПАО Сбербанк" className="input" />
          </Field>
          <Field label="БИК банка (9 цифр)">
            <input name="bik" inputMode="numeric" maxLength={9} defaultValue={org.bik ?? ""} placeholder="040702615" className="input font-mono" />
          </Field>
          <Field label="Расчётный счёт (р/с, 20 цифр)">
            <input name="checkingAccount" inputMode="numeric" maxLength={20} defaultValue={org.checkingAccount ?? ""} placeholder="40802810000000000001" className="input font-mono" />
          </Field>
          <Field label="Корреспондентский счёт (к/с, 20 цифр)">
            <input name="corrAccount" inputMode="numeric" maxLength={20} defaultValue={org.corrAccount ?? ""} placeholder="30101810907020000615" className="input font-mono" />
          </Field>
          <div className="sm:col-span-2">
            <SubmitButton>Сохранить реквизиты</SubmitButton>
          </div>
        </form>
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
        <Table>
          <thead>
            <tr>
              <th>Название</th>
              <th>Срок</th>
              <th>Наценка</th>
              <th>Мин. взнос</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {tariffs.map((t) => (
              <tr key={t.id} className={t.active ? "" : "opacity-50"}>
                <td className="font-medium">
                  {t.name} {t.isDefault && <Badge tone="green">по умолчанию</Badge>}
                </td>
                <td>{t.minMonths}–{t.maxMonths} мес.</td>
                <td>
                  {formatBp(t.markupBp)} {t.period === "MONTH" ? "в мес." : "за срок"} · от{" "}
                  {t.base === "PRICE" ? "цены" : "остатка"}
                </td>
                <td>{t.minDownBp ? formatBp(t.minDownBp) : "—"}</td>
                <td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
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
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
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
        subtitle="Компания, реквизиты для PDF-договоров, условия рассрочки, напоминания и безопасность"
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
          { id: "org", label: "Компания и реквизиты", content: orgAndRequisitesContent },
          { id: "tariffs", label: "Условия рассрочки", badge: tariffs.length, content: installmentTermsContent },
          { id: "reminders", label: "Напоминания", content: remindersContent },
          { id: "security", label: "Безопасность", content: securityContent },
        ]}
      />
    </div>
  );
}
