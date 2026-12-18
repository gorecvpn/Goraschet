import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Badge, Field } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { SecretCreator } from "@/components/SecretCreator";
import { formatBp } from "@/lib/money";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { DEFAULT_TEMPLATE, TEMPLATE_VARS } from "@/lib/contractTemplate";
import { effectiveStatus, daysLeft, STATUS_LABEL } from "@/lib/subscription";
import { formatLimitValue, getPlanLimits, INVOICE_STATUS_LABEL } from "@/lib/billing";
import { formatPromoBenefit } from "@/lib/promosPure";
import { appUrl } from "@/lib/url";
import type { Tariff } from "@prisma/client";
import { redeemPromoCodeAction, saveOrg, saveRequisites, saveTariff, saveReminders, saveTemplate, createApiKey, revokeApiKey, createWebhook, toggleWebhook, deleteWebhook, pingWebhooks } from "./actions";
import { disableBlacklist } from "../blacklist/actions";
import Link from "next/link";

export const metadata = { title: "Настройки" };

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

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const org = u.org;
  const [tariffs, keys, hooks, deliveries, plan, invoices, promoRedemptions] = await Promise.all([
    prisma.tariff.findMany({ where: { orgId: org.id }, orderBy: { minMonths: "asc" } }),
    prisma.apiKey.findMany({ where: { orgId: org.id }, orderBy: { createdAt: "desc" } }),
    prisma.webhook.findMany({ where: { orgId: org.id } }),
    prisma.webhookDelivery.findMany({ where: { webhook: { orgId: org.id } }, orderBy: { createdAt: "desc" }, take: 15 }),
    getPlanLimits(org.plan),
    prisma.subscriptionInvoice.findMany({ where: { orgId: org.id }, orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.promoRedemption.findMany({
      where: { orgId: org.id },
      include: { promoCode: { select: { code: true, type: true, value: true, partnerName: true } } },
      orderBy: { appliedAt: "desc" },
    }),
  ]);
  const st = effectiveStatus(org);
  return (
    <div className="space-y-4">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Настройки" />
      <nav className="no-print flex gap-1 overflow-x-auto text-sm">
        {[["#org", "Компания"], ["#requisites", "Реквизиты ИП/ООО"], ["#subscription", "Подписка"], ["#tariffs", "Тарифы наценки"], ["#reminders", "Напоминания"], ["#template", "Шаблон договора"], ["#api", "API и вебхуки"]].map(([h, l]) => <a key={h} href={h} className="whitespace-nowrap rounded-xl px-3 py-1.5 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800">{l}</a>)}
      </nav>

      <Card title="Компания" className="scroll-mt-20" actions={<span id="org" />}>
        <form action={saveOrg} className="grid gap-3 sm:grid-cols-2">
          <Field label="Название (в договорах и квитанциях)"><input name="name" required defaultValue={org.name} className="input" /></Field>
          <Field label="Телефон"><input name="phone" defaultValue={org.phone ? formatPhone(org.phone) : ""} className="input" /></Field>
          <Field label="E-mail"><input name="email" defaultValue={org.email ?? ""} className="input" /></Field>
          <Field label="Префикс номера договора"><input name="contractPrefix" defaultValue={org.contractPrefix} className="input" /></Field>
          <Field label="Округление платежей по умолчанию"><select name="roundTo" defaultValue={org.roundTo} className="input"><option value={1}>без округления</option><option value={100}>до 1 ₽</option><option value={1000}>до 10 ₽</option><option value={10000}>до 100 ₽</option><option value={100000}>до 1 000 ₽</option></select></Field>
          <Field label="Скоринг: доход должен быть больше платежа в N раз"><input name="scoringRatio" type="number" min={1} defaultValue={Math.round(org.scoringMinIncomeRatio / 100)} className="input" /></Field>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
            <SubmitButton>Сохранить</SubmitButton>
            <span className="muted text-sm">Код организации: <code>{org.code}</code></span>
          </div>
        </form>
        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4 text-sm dark:border-slate-800">
          <span>Общий чёрный список: {org.blacklistEnabled ? <Badge tone="green">подключён</Badge> : <Badge>не подключён</Badge>}</span>
          {org.blacklistEnabled ? <form action={disableBlacklist}><SubmitButton className="btn-sec btn-sm" confirm="Отключить общий чёрный список? Ваши записи перестанут быть видны другим.">Отключить</SubmitButton></form> : <Link href="/blacklist" className="btn-sec btn-sm">Подключить</Link>}
        </div>
      </Card>

      <Card title="Реквизиты ИП / ООО для договоров" className="scroll-mt-20" actions={<span id="requisites" />}>
        <p className="muted mb-3 text-sm">
          Эти реквизиты автоматически подставляются в готовый PDF договор Мурабаха, график платежей и акт приёма-передачи товара. ИНН проверяется по антифрод-базе платформы.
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

      <Card title="Подписка и счета" className="scroll-mt-20" actions={<span id="subscription" />}>
        <div className="grid gap-3 text-sm sm:grid-cols-3">
          <div><div className="muted text-xs">Статус</div><Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "amber" : "red"}>{STATUS_LABEL[st]}</Badge> {daysLeft(org) !== null && <span className="muted">осталось {daysLeft(org)} дн.</span>}</div>
          <div><div className="muted text-xs">Тариф</div>{plan.name} · {plan.priceMonthlyRub.toLocaleString("ru-RU")} ₽/мес</div>
          <div><div className="muted text-xs">Действует до</div>{formatDate(st === "TRIAL" ? org.trialEndsAt : org.paidUntil)}</div>
        </div>
        <p className="muted mt-3 text-sm">Лимиты: активных договоров — {formatLimitValue(plan.maxContracts)}, сотрудников — {formatLimitValue(plan.maxUsers)}, сделок Мурабаха — {formatLimitValue(plan.maxDeals)}, касс — {formatLimitValue(plan.maxCashboxes)}, инвесторов — {formatLimitValue(plan.maxInvestors)}; витрина — {plan.storefront ? "да" : "нет"}, API — {plan.api ? "да" : "нет"}, автонапоминания — {plan.autoReminders ? "да" : "нет"}. Продление и смену тарифа выполняет администратор платформы. Выгрузка данных доступна всегда.</p>
        {/* Промокоды и партнёрский код */}
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
            Промокод и партнёрская программа
          </div>
          {promoRedemptions.length > 0 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {promoRedemptions.map((r) => (
                <span
                  key={r.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/25 bg-emerald-50/80 px-3 py-1 text-xs font-medium text-[#116b35] dark:border-emerald-400/20 dark:bg-emerald-950/40 dark:text-emerald-300"
                >
                  <span className="font-mono font-bold">{r.promoCode.code}</span>
                  <span>({formatPromoBenefit(r.promoCode)})</span>
                  {r.promoCode.partnerName && (
                    <span className="muted">· партнёр: {r.promoCode.partnerName}</span>
                  )}
                </span>
              ))}
            </div>
          )}
          <form action={redeemPromoCodeAction} className="flex flex-wrap items-center gap-2">
            <input
              name="promoCode"
              required
              minLength={3}
              maxLength={32}
              placeholder="Введите промокод или код партнёра"
              className="input !w-64 font-mono text-sm uppercase"
            />
            <SubmitButton className="btn-sec btn-sm">Активировать</SubmitButton>
          </form>
        </div>

        {invoices.length > 0 && (
          <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">Счета на подписку</div>
            <Table>
              <thead>
                <tr>
                  <th>Номер</th>
                  <th>Период</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                  <th>Срок / оплата</th>
                  <th>Комментарий</th>
                </tr>
              </thead>
              <tbody>
                {invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="font-mono text-xs font-semibold">{inv.number}</td>
                    <td className="text-xs">{inv.periodMonths} мес.</td>
                    <td className="font-semibold tabular-nums whitespace-nowrap">{inv.amountRub.toLocaleString("ru-RU")} ₽</td>
                    <td>
                      <Badge tone={inv.status === "PAID" ? "green" : inv.status === "PENDING" ? "amber" : "slate"}>
                        {INVOICE_STATUS_LABEL[inv.status] ?? inv.status}
                      </Badge>
                    </td>
                    <td className="text-xs">
                      {inv.status === "PAID" && inv.paidAt
                        ? "Оплачен " + formatDate(inv.paidAt)
                        : inv.dueAt
                          ? "До " + formatDate(inv.dueAt)
                          : formatDate(inv.createdAt)}
                    </td>
                    <td className="muted text-xs">{inv.comment ?? (inv.paymentMethod ?? "—")}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      <Card title="Тарифы наценки" className="scroll-mt-20" actions={<><span id="tariffs" /><Modal trigger="+ Тариф" title="Новый тариф"><form action={saveTariff.bind(null, null)}><TariffFields /></form></Modal></>}>
        <p className="muted mb-3 text-sm">Ставка может зависеть от срока и доли первого взноса. При оформлении подбирается подходящий тариф с наибольшим порогом взноса.</p>
        <Table>
          <thead><tr><th>Тариф</th><th>Срок</th><th>Наценка</th><th>Мин. взнос</th><th></th></tr></thead>
          <tbody>{tariffs.map((t) => (
            <tr key={t.id} className={t.active ? "" : "opacity-50"}>
              <td className="font-medium">{t.name} {t.isDefault && <Badge tone="blue">по умолчанию</Badge>}</td>
              <td>{t.minMonths}–{t.maxMonths} мес.</td>
              <td>{formatBp(t.markupBp)} {t.period === "MONTH" ? "в мес." : "за срок"} · от {t.base === "PRICE" ? "цены" : "остатка"}</td>
              <td>{t.minDownBp ? formatBp(t.minDownBp) : "—"}</td>
              <td className="text-right"><Modal trigger="Изменить" title={t.name} triggerClass="btn-sec btn-sm"><form action={saveTariff.bind(null, t.id)}><TariffFields t={t} /></form></Modal></td>
            </tr>
          ))}</tbody>
        </Table>
      </Card>

      <Card title="Напоминания клиентам" className="scroll-mt-20" actions={<span id="reminders" />}>
        <form action={saveReminders} className="grid gap-3 sm:grid-cols-2">
          <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="enabled" defaultChecked={org.remindersEnabled} /> Напоминания включены</label>
          <Field label="За сколько дней до платежа"><input name="beforeDays" type="number" min={0} defaultValue={org.reminderBeforeDays} className="input" /></Field>
          <Field label="О просрочке — не чаще раза в N дней"><input name="everyDays" type="number" min={1} defaultValue={org.overdueReminderEveryDays} className="input" /></Field>
          <Field label="Отправлять с (час)"><input name="hourFrom" type="number" min={8} max={21} defaultValue={org.reminderHourFrom} className="input" /></Field>
          <Field label="до (час)"><input name="hourTo" type="number" min={9} max={22} defaultValue={org.reminderHourTo} className="input" /></Field>
          <Field label="Текст перед платежом" className="sm:col-span-2"><textarea name="templateBefore" rows={2} defaultValue={org.templateBefore} className="input" /></Field>
          <Field label="Текст в день платежа" className="sm:col-span-2"><textarea name="templateDue" rows={2} defaultValue={org.templateDue} className="input" /></Field>
          <Field label="Текст о просрочке" className="sm:col-span-2"><textarea name="templateOverdue" rows={2} defaultValue={org.templateOverdue} className="input" /></Field>
          <Field label="Реквизиты для оплаты (несколько — разделяйте строкой ---; подставляются по очереди)" className="sm:col-span-2"><textarea name="requisites" rows={4} defaultValue={org.requisites.join("\n---\n")} className="input" /></Field>
          <p className="muted text-xs sm:col-span-2">Переменные: {"{client} {contract} {amount} {date} {overdue} {company} {requisites}"}. Сообщения о долге ограничены по 230-ФЗ: не более 2 в сутки, 4 в неделю, 16 в месяц.</p>
          <div className="sm:col-span-2"><SubmitButton>Сохранить</SubmitButton></div>
        </form>
      </Card>

      <Card title="Шаблон договора" className="scroll-mt-20" actions={<span id="template" />}>
        <form action={saveTemplate} className="space-y-3">
          <textarea name="template" rows={14} defaultValue={org.contractTemplate ?? DEFAULT_TEMPLATE} className="input font-mono text-xs" />
          <p className="muted text-xs">Переменные: {TEMPLATE_VARS.map(([k, v]) => k + " — " + v).join("; ")}.</p>
          <div className="flex flex-wrap gap-3"><SubmitButton>Сохранить шаблон</SubmitButton><label className="flex items-center gap-2 text-sm"><input type="checkbox" name="reset" /> Вернуть встроенный</label></div>
        </form>
      </Card>

      <Card title="API и вебхуки" className="scroll-mt-20" actions={<span id="api" />}>
        {!plan.api && <p className="mb-3 rounded-xl bg-amber-50 p-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">API доступен на тарифе «Про» и выше.</p>}
        <p className="muted mb-3 text-sm">Документация: <a className="link" href="/developers" target="_blank">{appUrl("/developers")}</a></p>
        <div className="grid gap-4 lg:grid-cols-2">
          <div>
            <h3 className="mb-2 font-medium">Ключи API</h3>
            <SecretCreator action={createApiKey} submit="Выпустить ключ" hint="Ключ показывается один раз — сохраните его.">
              <input name="name" required placeholder="Название (например, «1С магазин»)" className="input" />
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="write" defaultChecked /> Разрешить создание заявок</label>
              <div className="grid grid-cols-2 gap-2"><input name="days" type="number" min={0} placeholder="Срок, дней (0 — бессрочно)" className="input" /><input name="ips" placeholder="Разрешённые IP через запятую" className="input" /></div>
            </SecretCreator>
            <ul className="mt-3 space-y-1 text-sm">{keys.map((k) => (
              <li key={k.id} className="flex items-center justify-between gap-2"><span><code>{k.prefix}…</code> {k.name} {k.revokedAt ? <Badge tone="red">отозван</Badge> : k.expiresAt && k.expiresAt < new Date() ? <Badge>истёк</Badge> : <Badge tone="green">{k.scopes.includes("applications:write") ? "запись" : "чтение"}</Badge>}</span>
                {!k.revokedAt && <form action={revokeApiKey.bind(null, k.id)}><SubmitButton className="btn-sec btn-sm" confirm="Отозвать ключ?">Отозвать</SubmitButton></form>}</li>
            ))}</ul>
          </div>
          <div>
            <h3 className="mb-2 font-medium">Вебхуки</h3>
            <SecretCreator action={createWebhook} submit="Добавить адрес" hint="Секрет подписи (whsec_…) показывается один раз.">
              <input name="url" required placeholder="https://example.ru/hook" className="input" />
              <div className="grid grid-cols-2 gap-2"><input name="basicUser" placeholder="Логин (Basic, необяз.)" className="input" /><input name="basicPass" type="password" placeholder="Пароль" className="input" /></div>
            </SecretCreator>
            <ul className="mt-3 space-y-1 text-sm">{hooks.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2"><span className="truncate">{h.url} {h.active ? <Badge tone="green">вкл</Badge> : <Badge>выкл</Badge>}</span>
                <span className="flex gap-1"><form action={toggleWebhook.bind(null, h.id)}><SubmitButton className="btn-sec btn-sm">{h.active ? "Выкл" : "Вкл"}</SubmitButton></form><form action={deleteWebhook.bind(null, h.id)}><SubmitButton className="btn-sec btn-sm" confirm="Удалить адрес?">✕</SubmitButton></form></span></li>
            ))}</ul>
            {hooks.length > 0 && <form action={pingWebhooks} className="mt-2"><SubmitButton className="btn-sec btn-sm">Проверить (ping)</SubmitButton></form>}
            {deliveries.length > 0 && (
              <ul className="mt-3 space-y-0.5 text-xs">{deliveries.map((d) => <li key={d.id} className="muted">{formatDateTime(d.createdAt)} · {d.event} · {d.status === "DELIVERED" ? "доставлено" : d.status === "FAILED" ? "ошибка" : "в очереди"}{d.responseCode ? " · " + d.responseCode : ""}{d.error ? " · " + d.error : ""}</li>)}</ul>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
