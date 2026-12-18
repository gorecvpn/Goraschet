import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { AdminInvoiceForm } from "@/components/AdminInvoiceForm";
import {
  computeSubscriptionStatus,
  ensureDefaultBillingPlans,
  formatLimitValue,
  getBillingPlans,
  INVOICE_STATUS_LABEL,
} from "@/lib/billing";
import { formatDate, startOfMonth } from "@/lib/dates";
import { STATUS_LABEL, effectiveStatus } from "@/lib/subscription";
import {
  adminCancelInvoice,
  adminCreateBillingPlan,
  adminCreateInvoice,
  adminDeleteBillingPlan,
  adminDeleteInvoice,
  adminExtendOrg30Days,
  adminMarkInvoicePaid,
  adminSaveBillingPlan,
  adminUpdateInvoice,
} from "../../actions";

export const metadata = { title: "Тарифы и биллинг" };

function rubText(n: number): string {
  return n.toLocaleString("ru-RU") + " ₽";
}

export default async function AdminBillingPage({
  searchParams,
}: {
  searchParams: Promise<{
    tab?: string;
    status?: string;
    q?: string;
    orgId?: string;
    ok?: string;
    err?: string;
  }>;
}) {
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "billing.read")) {
    return <AdminForbidden role={admin.role} section="Тарифы и биллинг" />;
  }
  await ensureDefaultBillingPlans();

  const sp = await searchParams;
  const tab = sp.tab === "invoices" || sp.tab === "expiring" ? sp.tab : "plans";
  const statusFilter =
    sp.status === "PENDING" || sp.status === "PAID" || sp.status === "CANCELED" ? sp.status : "ALL";
  const q = (sp.q ?? "").trim();
  const now = new Date();
  const monthStart = startOfMonth(now);

  const [plans, orgs, invoices, paidThisMonthAgg, paidTotalAgg, pendingAgg, activePromos] = await Promise.all([
    getBillingPlans({ includeInactive: true }),
    prisma.organization.findMany({
      select: {
        id: true,
        name: true,
        plan: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        paidUntil: true,
        billingModel: true,
        phone: true,
        email: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.subscriptionInvoice.findMany({
      where: {
        ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
        ...(q
          ? {
              OR: [
                { number: { contains: q, mode: "insensitive" } },
                { org: { name: { contains: q, mode: "insensitive" } } },
              ],
            }
          : {}),
      },
      include: { org: { select: { id: true, name: true } } },
      orderBy: { createdAt: "desc" },
      take: 300,
    }),
    prisma.subscriptionInvoice.aggregate({
      where: { status: "PAID", paidAt: { gte: monthStart } },
      _sum: { amountRub: true },
      _count: { id: true },
    }),
    prisma.subscriptionInvoice.aggregate({
      where: { status: "PAID" },
      _sum: { amountRub: true },
      _count: { id: true },
    }),
    prisma.subscriptionInvoice.aggregate({
      where: { status: "PENDING" },
      _sum: { amountRub: true },
      _count: { id: true },
    }),
      prisma.promoCode.findMany({
      where: {
        active: true,
        OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
      },
      select: { code: true, type: true, value: true, partnerName: true, maxUses: true, usedCount: true },
      orderBy: { createdAt: "desc" },
    }),
  ]);
  const usablePromos = activePromos.filter((p) => p.maxUses == null || p.usedCount < p.maxUses);

  const planByCode = new Map(plans.map((p) => [p.code.toLowerCase(), p]));

  // Count how many orgs use each plan
  const orgCountByPlan = new Map<string, number>();
  for (const o of orgs) {
    const k = o.plan.toLowerCase();
    orgCountByPlan.set(k, (orgCountByPlan.get(k) ?? 0) + 1);
  }

  // Expiring & expired organizations sorted most-urgent first
  const urgentOrgs = orgs
    .map((o) => ({
      org: o,
      computed: computeSubscriptionStatus(o, now),
      effective: effectiveStatus(o, now),
    }))
    .filter((x) => x.computed.state === "expired" || x.computed.state === "expiring_soon")
    .sort((a, b) => {
      if (a.computed.state !== b.computed.state) {
        return a.computed.state === "expired" ? -1 : 1;
      }
      return (a.computed.daysLeft ?? 999) - (b.computed.daysLeft ?? 999);
    });

  const paidThisMonthRub = paidThisMonthAgg._sum.amountRub ?? 0;
  const paidTotalRub = paidTotalAgg._sum.amountRub ?? 0;
  const pendingCount = pendingAgg._count.id ?? 0;
  const pendingSumRub = pendingAgg._sum.amountRub ?? 0;

  const invoicesReturnTo =
    "/admin/billing?" +
    new URLSearchParams({
      tab: "invoices",
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(q ? { q } : {}),
    }).toString();

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Тарифы и биллинг"
        subtitle="Редактор тарифов и лимитов ГораСчёт, счета на подписку и контроль истекающих подписок"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/invoices" className="btn-sec btn-sm">
              ↓ Счета CSV
            </a>
            <Modal trigger="+ Новый тариф" title="Создать тарифный план" triggerClass="btn btn-sm">
              <form action={adminCreateBillingPlan} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <label className="block text-xs">
                    <span className="muted">Код тарифа (латиница) *</span>
                    <input name="code" required placeholder="vip_partner" className="input mt-1 font-mono" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Название *</span>
                    <input name="name" required placeholder="Партнёрский" className="input mt-1" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="muted">Описание</span>
                  <input name="description" placeholder="Краткое описание тарифа" className="input mt-1" />
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <label className="block text-xs">
                    <span className="muted">Цена / мес, ₽</span>
                    <input name="priceMonthlyRub" type="number" min={0} defaultValue={0} className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Цена / год, ₽</span>
                    <input name="priceYearlyRub" type="number" min={0} defaultValue={0} className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Триал, дн.</span>
                    <input name="trialDays" type="number" min={0} defaultValue={14} className="input mt-1" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  <label className="block text-xs">
                    <span className="muted">Договоры (пусто = ∞)</span>
                    <input name="maxContracts" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Сотрудники (пусто = ∞)</span>
                    <input name="maxUsers" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Сделки Мурабаха (пусто = ∞)</span>
                    <input name="maxDeals" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Юрлица/ИП (пусто = ∞)</span>
                    <input name="maxEntities" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Кассы (пусто = ∞)</span>
                    <input name="maxCashboxes" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                  <label className="block text-xs">
                    <span className="muted">Инвесторы (пусто = ∞)</span>
                    <input name="maxInvestors" type="number" min={0} placeholder="безлимит" className="input mt-1" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="muted">Возможности (по одной в строке)</span>
                  <textarea name="featuresText" rows={3} placeholder="Безлимитные договоры&#10;Персональная поддержка" className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block text-xs">
                    <span className="muted">Порядок сортировки</span>
                    <input name="sortOrder" type="number" min={0} defaultValue={100} className="input mt-1" />
                  </label>
                  <div className="flex flex-wrap items-center gap-3 pt-4 text-xs">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="active" defaultChecked /> Активен
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="storefront" /> Витрина
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="api" /> API
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" name="autoReminders" defaultChecked /> Напоминания
                    </label>
                  </div>
                </div>
                <SubmitButton className="btn w-full">Создать тариф</SubmitButton>
              </form>
            </Modal>
          </div>
        }
      />

      {/* KPI Summary Cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Оплачено за месяц"
          value={rubText(paidThisMonthRub)}
          hint={(paidThisMonthAgg._count.id ?? 0) + " оплаченных счетов"}
          tone="good"
          accent="mint"
        />
        <Stat
          label="Всего оплачено по счетам"
          value={rubText(paidTotalRub)}
          hint={(paidTotalAgg._count.id ?? 0) + " счетов за всё время"}
          accent="sky"
        />
        <Stat
          label="Ожидают оплаты"
          value={String(pendingCount)}
          hint={"На сумму " + rubText(pendingSumRub)}
          tone={pendingCount > 0 ? "warn" : "default"}
          href="/admin/billing?tab=invoices&status=PENDING"
        />
        <Stat
          label="Истекают ≤ 7 дней"
          value={String(urgentOrgs.length)}
          hint="Требуют продления или счёта"
          tone={urgentOrgs.length > 0 ? "bad" : "good"}
          href="/admin/billing?tab=expiring"
        />
      </div>

      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { key: "plans", label: "Тарифы и лимиты (" + plans.length + ")" },
          { key: "invoices", label: "Счета и оплаты (" + pendingCount + " ожидают)" },
          { key: "expiring", label: "Истекающие подписки (" + urgentOrgs.length + ")" },
        ].map((t) => (
          <Link
            key={t.key}
            href={"/admin/billing?tab=" + t.key}
            className={tab === t.key ? "btn btn-sm" : "btn-sec btn-sm"}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {/* TAB 1: PLANS EDITOR */}
      {tab === "plans" && (
        <div className="space-y-4">
          {plans.map((pl) => {
            const usedBy = orgCountByPlan.get(pl.code.toLowerCase()) ?? 0;
            return (
              <Card
                key={pl.id}
                title={
                  <div className="flex flex-wrap items-center gap-2">
                    <span>{pl.name}</span>
                    <code className="rounded-lg bg-[#edf4f0] px-2 py-0.5 text-xs font-semibold text-[#116b35] dark:bg-emerald-950/70 dark:text-emerald-300">
                      {pl.code}
                    </code>
                    {pl.active ? <Badge tone="green">Активен</Badge> : <Badge tone="slate">Скрыт</Badge>}
                    <Badge tone="blue">Компаний: {usedBy}</Badge>
                  </div>
                }
                actions={
                  plans.length <= 1 ? (
                    <span className="muted text-xs">Единственный тариф</span>
                  ) : usedBy === 0 ? (
                    <form action={adminDeleteBillingPlan.bind(null, pl.id)}>
                      <SubmitButton
                        className="btn-sec btn-sm text-rose-600"
                        confirm={"Удалить тариф «" + pl.name + "»?"}
                      >
                        Удалить
                      </SubmitButton>
                    </form>
                  ) : (
                    <Modal
                      trigger="Перенести и удалить"
                      title={"Удалить тариф «" + pl.name + "»"}
                      triggerClass="btn-sec btn-sm text-rose-600"
                    >
                      <form action={adminDeleteBillingPlan.bind(null, pl.id)} className="space-y-3">
                        <p className="muted text-xs">
                          На этом тарифе сейчас компаний: <b>{usedBy}</b>. Выберите тариф, на который они будут переведены перед удалением.
                        </p>
                        <label className="block text-xs">
                          <span className="muted">Перевести компании на тариф *</span>
                          <select name="fallbackPlanCode" required className="input mt-1">
                            {plans
                              .filter((other) => other.id !== pl.id)
                              .map((other) => (
                                <option key={other.id} value={other.code}>
                                  {other.name} ({other.priceMonthlyRub.toLocaleString("ru-RU")} ₽/мес)
                                </option>
                              ))}
                          </select>
                        </label>
                        <SubmitButton
                          className="btn-danger w-full"
                          confirm={"Перевести " + usedBy + " компаний и удалить тариф «" + pl.name + "»?"}
                        >
                          Перевести компании и удалить тариф
                        </SubmitButton>
                      </form>
                    </Modal>
                  )
                }
              >
                <form action={adminSaveBillingPlan.bind(null, pl.id)} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <label className="block text-xs">
                      <span className="muted">Название *</span>
                      <input name="name" required defaultValue={pl.name} className="input mt-1" />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Цена / мес, ₽</span>
                      <input
                        name="priceMonthlyRub"
                        type="number"
                        min={0}
                        defaultValue={pl.priceMonthlyRub}
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Цена / год, ₽</span>
                      <input
                        name="priceYearlyRub"
                        type="number"
                        min={0}
                        defaultValue={pl.priceYearlyRub}
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Триал (дней)</span>
                      <input
                        name="trialDays"
                        type="number"
                        min={0}
                        defaultValue={pl.trialDays}
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                  </div>

                  <label className="block text-xs">
                    <span className="muted">Описание</span>
                    <input name="description" defaultValue={pl.description ?? ""} className="input mt-1" />
                  </label>

                  <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
                    <label className="block text-xs">
                      <span className="muted">Договоры (пусто = ∞)</span>
                      <input
                        name="maxContracts"
                        type="number"
                        min={0}
                        defaultValue={pl.maxContracts ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Сотрудники (пусто = ∞)</span>
                      <input
                        name="maxUsers"
                        type="number"
                        min={0}
                        defaultValue={pl.maxUsers ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Сделки Мурабаха (пусто = ∞)</span>
                      <input
                        name="maxDeals"
                        type="number"
                        min={0}
                        defaultValue={pl.maxDeals ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Юрлица/ИП (пусто = ∞)</span>
                      <input
                        name="maxEntities"
                        type="number"
                        min={0}
                        defaultValue={pl.maxEntities ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Кассы (пусто = ∞)</span>
                      <input
                        name="maxCashboxes"
                        type="number"
                        min={0}
                        defaultValue={pl.maxCashboxes ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                    <label className="block text-xs">
                      <span className="muted">Инвесторы (пусто = ∞)</span>
                      <input
                        name="maxInvestors"
                        type="number"
                        min={0}
                        defaultValue={pl.maxInvestors ?? ""}
                        placeholder="безлимит"
                        className="input mt-1 tabular-nums"
                      />
                    </label>
                  </div>

                  <div className="grid gap-3 lg:grid-cols-3">
                    <label className="block text-xs lg:col-span-2">
                      <span className="muted">Список возможностей (по одной в строке)</span>
                      <textarea
                        name="featuresText"
                        rows={2}
                        defaultValue={pl.featuresText ?? ""}
                        className="input mt-1"
                      />
                    </label>
                    <div className="space-y-2">
                      <label className="block text-xs">
                        <span className="muted">Порядок сортировки</span>
                        <input
                          name="sortOrder"
                          type="number"
                          min={0}
                          defaultValue={pl.sortOrder}
                          className="input mt-1 tabular-nums"
                        />
                      </label>
                      <div className="flex flex-wrap gap-3 text-xs">
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" name="active" defaultChecked={pl.active} /> Активен
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" name="storefront" defaultChecked={pl.storefront} /> Витрина
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" name="api" defaultChecked={pl.api} /> API
                        </label>
                        <label className="flex items-center gap-1.5">
                          <input type="checkbox" name="autoReminders" defaultChecked={pl.autoReminders} /> Напоминания
                        </label>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0f2d1e]/[0.07] pt-3 text-xs dark:border-emerald-400/10">
                    <span className="muted">
                      Текущие лимиты: договоров — {formatLimitValue(pl.maxContracts)}, сотрудников —{" "}
                      {formatLimitValue(pl.maxUsers)}, сделок Мурабаха — {formatLimitValue(pl.maxDeals)}
                    </span>
                    <SubmitButton className="btn btn-sm">Сохранить тариф</SubmitButton>
                  </div>
                </form>
              </Card>
            );
          })}
        </div>
      )}

      {/* TAB 2: INVOICES & PAYMENTS */}
      {tab === "invoices" && (
        <div className="space-y-5">
          <Card title="Выставить счёт компании">
            {orgs.length === 0 ? (
              <Empty>Нет зарегистрированных компаний</Empty>
            ) : (
              <AdminInvoiceForm
                orgs={orgs.map((o) => ({ id: o.id, name: o.name, plan: o.plan }))}
                plans={plans.map((p) => ({
                  code: p.code,
                  name: p.name,
                  priceMonthlyRub: p.priceMonthlyRub,
                  priceYearlyRub: p.priceYearlyRub,
                }))}
                promos={usablePromos.map((p) => ({
                  code: p.code,
                  type: p.type,
                  value: p.value,
                  partnerName: p.partnerName,
                }))}
                defaultOrgId={sp.orgId ?? ""}
                returnTo={invoicesReturnTo}
                action={adminCreateInvoice}
              />
            )}
          </Card>

          <Card
            title={"История счетов (" + invoices.length + ")"}
            actions={
              <form className="flex flex-wrap items-center gap-2" action="/admin/billing" method="get">
                <input type="hidden" name="tab" value="invoices" />
                <select name="status" defaultValue={statusFilter} className="input !w-auto !py-1.5 text-xs">
                  <option value="ALL">Все статусы</option>
                  <option value="PENDING">Ожидают оплаты</option>
                  <option value="PAID">Оплачены</option>
                  <option value="CANCELED">Отменены</option>
                </select>
                <input
                  name="q"
                  defaultValue={q}
                  placeholder="Номер или компания..."
                  className="input !w-48 !py-1.5 text-xs"
                />
                <button className="btn-sec btn-sm">Найти</button>
              </form>
            }
          >
            {invoices.length === 0 ? (
              <Empty>Счетов по выбранному фильтру пока нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Номер</th>
                    <th>Компания</th>
                    <th>Тариф</th>
                    <th>Период</th>
                    <th>Сумма</th>
                    <th>Способ</th>
                    <th>Статус</th>
                    <th>Дата / Срок</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {invoices.map((inv) => {
                    const pl = planByCode.get(inv.planCode.toLowerCase());
                    return (
                      <tr key={inv.id}>
                        <td className="font-mono text-xs font-semibold">{inv.number}</td>
                        <td>
                          <Link
                            href={"/admin/companies/" + inv.org.id}
                            className="font-medium text-[#116b35] hover:underline dark:text-emerald-300"
                          >
                            {inv.org.name}
                          </Link>
                          {inv.comment && <div className="muted text-xs">{inv.comment}</div>}
                        </td>
                        <td className="text-xs">{pl ? pl.name : inv.planCode}</td>
                        <td className="text-xs tabular-nums">{inv.periodMonths} мес.</td>
                        <td className="font-semibold tabular-nums whitespace-nowrap">{rubText(inv.amountRub)}</td>
                        <td className="text-xs">{inv.paymentMethod ?? "—"}</td>
                        <td>
                          <Badge
                            tone={
                              inv.status === "PAID"
                                ? "green"
                                : inv.status === "PENDING"
                                  ? "amber"
                                  : "slate"
                            }
                          >
                            {INVOICE_STATUS_LABEL[inv.status] ?? inv.status}
                          </Badge>
                        </td>
                        <td className="text-xs">
                          <div>Создан: {formatDate(inv.createdAt)}</div>
                          {inv.status === "PAID" && inv.paidAt && (
                            <div className="text-[#148f47] dark:text-emerald-400">
                              Оплачен: {formatDate(inv.paidAt)}
                            </div>
                          )}
                          {inv.status === "PENDING" && inv.dueAt && (
                            <div className="muted">До: {formatDate(inv.dueAt)}</div>
                          )}
                        </td>
                        <td className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {inv.status === "PENDING" && (
                              <>
                                <form action={adminMarkInvoicePaid.bind(null, inv.id, invoicesReturnTo)}>
                                  <SubmitButton className="btn btn-sm">Оплачено</SubmitButton>
                                </form>
                                <Modal
                                  trigger="Изменить"
                                  title={"Редактировать счёт " + inv.number}
                                  triggerClass="btn-sec btn-sm"
                                >
                                  <form
                                    action={adminUpdateInvoice.bind(null, inv.id, invoicesReturnTo)}
                                    className="space-y-3"
                                  >
                                    <div className="grid grid-cols-2 gap-2">
                                      <label className="block text-xs">
                                        <span className="muted">Сумма, ₽ *</span>
                                        <input
                                          name="amountRub"
                                          type="number"
                                          min={0}
                                          required
                                          defaultValue={inv.amountRub}
                                          className="input mt-1 tabular-nums"
                                        />
                                      </label>
                                      <label className="block text-xs">
                                        <span className="muted">Период, мес. *</span>
                                        <input
                                          name="periodMonths"
                                          type="number"
                                          min={1}
                                          max={36}
                                          required
                                          defaultValue={inv.periodMonths}
                                          className="input mt-1 tabular-nums"
                                        />
                                      </label>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2">
                                      <label className="block text-xs">
                                        <span className="muted">Оплатить до</span>
                                        <input
                                          name="dueAt"
                                          type="date"
                                          defaultValue={inv.dueAt ? inv.dueAt.toISOString().slice(0, 10) : ""}
                                          className="input mt-1"
                                        />
                                      </label>
                                      <label className="block text-xs">
                                        <span className="muted">Способ оплаты</span>
                                        <input
                                          name="paymentMethod"
                                          defaultValue={inv.paymentMethod ?? ""}
                                          placeholder="Безналичный / Перевод / Карта"
                                          className="input mt-1"
                                        />
                                      </label>
                                    </div>
                                    <label className="block text-xs">
                                      <span className="muted">Комментарий</span>
                                      <input
                                        name="comment"
                                        defaultValue={inv.comment ?? ""}
                                        className="input mt-1"
                                      />
                                    </label>
                                    <SubmitButton className="btn w-full">Сохранить изменения</SubmitButton>
                                  </form>
                                </Modal>
                                <Modal
                                  trigger="Отменить"
                                  title={"Отменить счёт " + inv.number}
                                  triggerClass="btn-sec btn-sm text-amber-700 dark:text-amber-300"
                                >
                                  <form
                                    action={adminCancelInvoice.bind(null, inv.id, invoicesReturnTo)}
                                    className="space-y-3"
                                  >
                                    <p className="muted text-xs">
                                      Компания увидит статус «Отменён» и указанную причину в разделе настроек «Подписка и оплата».
                                    </p>
                                    <label className="block text-xs">
                                      <span className="muted">Причина отмены (необязательно)</span>
                                      <input
                                        name="reason"
                                        placeholder="Например: выставлен ошибочно или заменён новым счётом"
                                        className="input mt-1"
                                      />
                                    </label>
                                    <SubmitButton className="btn-danger w-full">Отменить счёт</SubmitButton>
                                  </form>
                                </Modal>
                              </>
                            )}
                            {inv.status !== "PAID" && (
                              <form action={adminDeleteInvoice.bind(null, inv.id, invoicesReturnTo)}>
                                <SubmitButton
                                  className="btn-danger btn-sm"
                                  confirm={"Удалить счёт " + inv.number + " навсегда?"}
                                >
                                  Удалить
                                </SubmitButton>
                              </form>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {/* TAB 3: EXPIRING & EXPIRED SUBSCRIPTIONS */}
      {tab === "expiring" && (
        <Card title={"Истекающие и истёкшие подписки (" + urgentOrgs.length + ")"}>
          {urgentOrgs.length === 0 ? (
            <Empty>Нет компаний с истекающей или истёкшей подпиской — всё в порядке!</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Компания</th>
                  <th>Тариф</th>
                  <th>Статус</th>
                  <th>Срок действия</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {urgentOrgs.map(({ org, computed, effective }) => {
                  const pl = planByCode.get(org.plan.toLowerCase());
                  return (
                    <tr key={org.id}>
                      <td>
                        <Link
                          href={"/admin/companies/" + org.id}
                          className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                        >
                          {org.name}
                        </Link>
                        {(org.phone || org.email) && (
                          <div className="muted text-xs">{[org.phone, org.email].filter(Boolean).join(" · ")}</div>
                        )}
                      </td>
                      <td className="text-xs">
                        {pl ? pl.name : org.plan}
                        {pl && <div className="muted">{rubText(pl.priceMonthlyRub)}/мес</div>}
                      </td>
                      <td>
                        <Badge tone={computed.state === "expired" ? "red" : "amber"}>
                          {STATUS_LABEL[effective]}
                        </Badge>
                      </td>
                      <td className="text-xs">
                        {computed.state === "expired" ? (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            Истекла {formatDate(computed.endsAt)}
                          </span>
                        ) : (
                          <span className="font-semibold text-amber-700 dark:text-amber-300">
                            Осталось {computed.daysLeft} дн. (до {formatDate(computed.endsAt)})
                          </span>
                        )}
                      </td>
                      <td className="text-right">
                        <div className="flex justify-end gap-1.5">
                          <Link
                            href={"/admin/billing?tab=invoices&orgId=" + org.id}
                            className="btn-sec btn-sm"
                          >
                            Выставить счёт
                          </Link>
                          <form action={adminExtendOrg30Days.bind(null, org.id, "/admin/billing?tab=expiring")}>
                            <SubmitButton className="btn btn-sm">Продлить +30 дн.</SubmitButton>
                          </form>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}
    </div>
  );
}
