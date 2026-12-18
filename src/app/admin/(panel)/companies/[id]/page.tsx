import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { daysLeft, effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { getBillingPlans, getPlanLimits, INVOICE_STATUS_LABEL } from "@/lib/billing";
import { formatDate, formatDateTime, toISODate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABEL } from "@/lib/access";
import { ACTION_LABEL } from "@/lib/audit";
import {
  BILLING_MODEL_LABEL,
  P2P_DEAL_STATUS_LABEL,
  P2P_DEAL_STATUS_TONE,
  PLATFORM_FEE_STATUS_LABEL,
  SALES_FEE_BASE_LABEL,
} from "@/lib/p2p";
import {
  adminCreateUser,
  adminDeleteCompany,
  adminDeleteUser,
  adminUpdateCompanyInfo,
  adminUpdateFeeStatus,
  adminCancelInvoice,
  adminMarkInvoicePaid,
  adminUpdateStaffUser,
  toggleOrgStatus,
  adminStartImpersonation,
  updateSubscription,
} from "../../../actions";

export const metadata = { title: "Карточка компании" };

export default async function AdminCompanyDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "companies.read")) {
    return <AdminForbidden role={admin.role} section="Карточка компании" />;
  }
  const canWriteCompany = hasAdminPermission(admin.role, "companies.write");
  const canImpersonate = hasAdminPermission(admin.role, "impersonate");

  const org = await prisma.organization.findUnique({
    where: { id },
    include: {
      users: { orderBy: { createdAt: "asc" } },
      cashboxes: { include: { responsible: { select: { name: true } } }, orderBy: { createdAt: "asc" } },
      investors: { where: { archived: false }, orderBy: { createdAt: "desc" }, take: 20 },
      suppliers: { where: { archived: false }, orderBy: { createdAt: "desc" }, take: 20 },
      _count: {
        select: {
          clients: true,
          contracts: true,
          payments: true,
          applications: true,
          products: true,
          investors: true,
          suppliers: true,
          cashboxes: true,
          p2pOffers: true,
        },
      },
    },
  });
  if (!org) notFound();

  const [
    contractAgg,
    activeContractsAgg,
    paymentsAgg,
    cashBalances,
    recentClients,
    recentContracts,
    recentPayments,
    murabahaDeals,
    fees,
    auditLogs,
    billingPlans,
    planLimits,
    invoices,
  ] = await Promise.all([
    prisma.contract.aggregate({ where: { orgId: id }, _sum: { total: true, price: true, markup: true } }),
    prisma.contract.aggregate({ where: { orgId: id, status: "ACTIVE" }, _count: { id: true }, _sum: { total: true } }),
    prisma.payment.aggregate({ where: { orgId: id }, _sum: { amount: true } }),
    prisma.cashTransaction.groupBy({ by: ["cashboxId"], where: { orgId: id }, _sum: { amount: true } }),
    prisma.client.findMany({
      where: { orgId: id },
      include: { _count: { select: { contracts: true } } },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.contract.findMany({
      where: { orgId: id },
      include: { client: { select: { fullName: true, phone: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.payment.findMany({
      where: { orgId: id },
      include: {
        contract: { select: { number: true, client: { select: { fullName: true } } } },
        cashbox: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 15,
    }),
    prisma.p2pDeal.findMany({
      where: { selectedOrgId: id },
      include: { buyer: { select: { publicId: true } }, seller: { select: { publicId: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.platformFeeAccrual.findMany({
      where: { orgId: id },
      include: { deal: { select: { code: true, itemName: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    prisma.auditLog.findMany({
      where: { orgId: id },
      include: { user: { select: { name: true } } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    getBillingPlans({ includeInactive: true }),
    getPlanLimits(org.plan),
    prisma.subscriptionInvoice.findMany({
      where: { orgId: id },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  const st = effectiveStatus(org);
  const left = daysLeft(org);
  const balMap = new Map(cashBalances.map((b) => [b.cashboxId, b._sum.amount ?? 0]));
  const totalCash = [...balMap.values()].reduce((a, b) => a + b, 0);
  const unpaidFees = fees.filter((f) => f.status === "UNPAID").reduce((a, b) => a + b.feeAmount, 0);
  const paidFees = fees.filter((f) => f.status === "PAID").reduce((a, b) => a + b.feeAmount, 0);
  const returnTo = "/admin/companies/" + org.id;

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title={org.name}
        subtitle={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "blue" : "red"}>{STATUS_LABEL[st]}</Badge>
            <Badge tone="slate">{planLimits.name}</Badge>
            <Badge tone="slate">{BILLING_MODEL_LABEL[org.billingModel]}</Badge>
            {org.exchangeEnabled && <Badge tone="blue">Биржа Мурабаха</Badge>}
            {org.exchangeVerified && <Badge tone="green">Верифицирована</Badge>}
            <span className="muted text-xs">
              Код: <span className="font-mono">{org.code}</span>
              {org.email ? " · " + org.email : ""}
              {org.phone ? " · " + formatPhone(org.phone) : ""}
              {" · "}Создана {formatDate(org.createdAt)}
            </span>
          </div>
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/admin/companies" className="btn-sec btn-sm">
              ← Все компании
            </Link>
            {canImpersonate && org.users.some((u) => u.active) && (
              <form action={adminStartImpersonation.bind(null, org.id)}>
                <SubmitButton className="btn btn-sm">Войти как компания</SubmitButton>
              </form>
            )}
            {canWriteCompany && (
              st === "BLOCKED" ? (
                <form action={toggleOrgStatus.bind(null, org.id, "ACTIVE", returnTo)}>
                  <SubmitButton className="btn btn-sm">Активировать</SubmitButton>
                </form>
              ) : (
                <form action={toggleOrgStatus.bind(null, org.id, "BLOCKED", returnTo)}>
                  <SubmitButton className="btn-danger btn-sm">Заблокировать</SubmitButton>
                </form>
              )
            )}
          </div>
        }
      />

      {/* Company KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Портфель договоров"
          value={formatRub(contractAgg._sum.total ?? 0)}
          hint={"Всего: " + org._count.contracts + " · Активных: " + activeContractsAgg._count.id}
          accent="mint"
        />
        <Stat
          label="Собрано оплат"
          value={formatRub(paymentsAgg._sum.amount ?? 0)}
          hint={org._count.payments + " платежей · Остаток касс: " + formatRub(totalCash)}
          accent="sky"
        />
        <Stat
          label="База компании"
          value={org._count.clients + " клиентов"}
          hint={"Заявок: " + org._count.applications + " · Товаров: " + org._count.products}
          accent="lavender"
        />
        <Stat
          label="Комиссии платформы"
          value={formatRub(unpaidFees)}
          hint={"К оплате · Оплачено: " + formatRub(paidFees)}
          tone={unpaidFees > 0 ? "warn" : "good"}
          accent="peach"
        />
      </div>

      {/* Быстрый доступ к данным компании */}
      <Card title="Быстрый доступ к данным компании">
        <div className="flex flex-wrap gap-2">
          <Link
            href={"/admin/clients?orgId=" + org.id}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0f2d1e]/[0.09] bg-[#f6fbf8] px-3.5 py-2 text-xs font-semibold text-[#0d2118] transition hover:border-emerald-500/40 hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-white dark:hover:bg-emerald-900/50"
          >
            <span>Клиенты</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-[#116b35] tabular-nums dark:text-emerald-300">
              {org._count.clients}
            </span>
          </Link>
          <Link
            href={"/admin/contracts?orgId=" + org.id}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0f2d1e]/[0.09] bg-[#f6fbf8] px-3.5 py-2 text-xs font-semibold text-[#0d2118] transition hover:border-emerald-500/40 hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-white dark:hover:bg-emerald-900/50"
          >
            <span>Договоры</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-[#116b35] tabular-nums dark:text-emerald-300">
              {org._count.contracts}
            </span>
          </Link>
          <Link
            href={"/admin/applications?orgId=" + org.id}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0f2d1e]/[0.09] bg-[#f6fbf8] px-3.5 py-2 text-xs font-semibold text-[#0d2118] transition hover:border-emerald-500/40 hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-white dark:hover:bg-emerald-900/50"
          >
            <span>Заявки</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-[#116b35] tabular-nums dark:text-emerald-300">
              {org._count.applications}
            </span>
          </Link>
          <Link
            href={"/admin/payments?orgId=" + org.id}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0f2d1e]/[0.09] bg-[#f6fbf8] px-3.5 py-2 text-xs font-semibold text-[#0d2118] transition hover:border-emerald-500/40 hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-white dark:hover:bg-emerald-900/50"
          >
            <span>Оплаты и должники</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-[#116b35] tabular-nums dark:text-emerald-300">
              {org._count.payments}
            </span>
          </Link>
          <Link
            href={"/admin/finance?orgId=" + org.id}
            className="inline-flex items-center gap-2 rounded-xl border border-[#0f2d1e]/[0.09] bg-[#f6fbf8] px-3.5 py-2 text-xs font-semibold text-[#0d2118] transition hover:border-emerald-500/40 hover:bg-emerald-50 dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-white dark:hover:bg-emerald-900/50"
          >
            <span>Кассы и активы</span>
            <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-[#116b35] tabular-nums dark:text-emerald-300">
              {org._count.cashboxes + org._count.investors + org._count.suppliers + org._count.products}
            </span>
          </Link>
        </div>
      </Card>

      {/* Subscription & Billing Settings + Staff */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Данные компании">
          <form action={adminUpdateCompanyInfo.bind(null, org.id)} className="space-y-3">
            <input type="hidden" name="returnTo" value={returnTo} />
            <label className="block text-xs">
              <span className="muted">Название</span>
              <input name="companyName" required defaultValue={org.name} className="input mt-1" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                <span className="muted">Код (slug) витрины</span>
                <input name="slug" defaultValue={org.code} className="input mt-1" />
              </label>
              <label className="text-xs">
                <span className="muted">Телефон</span>
                <input name="phone" defaultValue={org.phone ?? ""} className="input mt-1" />
              </label>
            </div>
            <label className="block text-xs">
              <span className="muted">E-mail</span>
              <input name="email" type="email" defaultValue={org.email ?? ""} className="input mt-1" />
            </label>
            <div className="border-t border-[#0f2d1e]/[0.07] pt-3 dark:border-emerald-400/10">
              <div className="mb-2 text-xs font-semibold text-[#116b35] dark:text-emerald-300">Реквизиты ИП / ООО</div>
              <div className="space-y-2">
                <label className="block text-xs">
                  <span className="muted">Полное юридическое наименование</span>
                  <input name="legalName" defaultValue={org.legalName ?? ""} placeholder="ИП / ООО «...»" className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">ИНН (10 или 12 цифр)</span>
                    <input name="inn" inputMode="numeric" maxLength={12} defaultValue={org.inn ?? ""} className="input mt-1 font-mono" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">КПП (9 цифр)</span>
                    <input name="kpp" inputMode="numeric" maxLength={9} defaultValue={org.kpp ?? ""} className="input mt-1 font-mono" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">ОГРН / ОГРНИП</span>
                    <input name="ogrn" inputMode="numeric" maxLength={15} defaultValue={org.ogrn ?? ""} className="input mt-1 font-mono" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Город договора</span>
                    <input name="contractCity" defaultValue={org.contractCity ?? ""} placeholder="Грозный" className="input mt-1" />
                  </label>
                </div>
                <label className="block text-xs">
                  <span className="muted">Юридический адрес</span>
                  <input name="legalAddress" defaultValue={org.legalAddress ?? ""} placeholder="г. Грозный, ..." className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Должность подписанта</span>
                    <input name="signerTitle" defaultValue={org.signerTitle ?? ""} placeholder="Индивидуальный предприниматель" className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">ФИО подписанта</span>
                    <input name="signerName" defaultValue={org.signerName ?? ""} className="input mt-1" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Банк</span>
                    <input name="bankName" defaultValue={org.bankName ?? ""} className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">БИК (9 цифр)</span>
                    <input name="bik" inputMode="numeric" maxLength={9} defaultValue={org.bik ?? ""} className="input mt-1 font-mono" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Расчётный счёт (р/с, 20 цифр)</span>
                    <input name="checkingAccount" inputMode="numeric" maxLength={20} defaultValue={org.checkingAccount ?? ""} className="input mt-1 font-mono" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Корр. счёт (к/с, 20 цифр)</span>
                    <input name="corrAccount" inputMode="numeric" maxLength={20} defaultValue={org.corrAccount ?? ""} className="input mt-1 font-mono" />
                  </label>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="blacklistEnabled" defaultChecked={org.blacklistEnabled} />
                Участвует в общем чёрном списке
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="storefrontEnabled" defaultChecked={org.storefrontEnabled} />
                Публичная витрина включена
              </label>
            </div>
            <div className="flex flex-wrap gap-2">
              <SubmitButton className="btn">Сохранить данные</SubmitButton>
            </div>
          </form>
          <form action={adminDeleteCompany.bind(null, org.id)} className="mt-3 border-t border-[#0f2d1e]/[0.07] pt-3 dark:border-emerald-400/10">
            <SubmitButton
              className="btn-danger btn-sm"
              confirm={"Удалить компанию «" + org.name + "» вместе со всеми её сотрудниками, клиентами, договорами, оплатами и кассами? Это действие необратимо."}
            >
              Удалить компанию
            </SubmitButton>
          </form>
        </Card>

        <Card title="Тариф, биллинг и Биржа Мурабаха">
          <form action={updateSubscription.bind(null, org.id)} className="space-y-3">
            <input type="hidden" name="returnTo" value={returnTo} />
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                <span className="muted">Статус подписки</span>
                <select name="status" defaultValue={org.subscriptionStatus} className="input mt-1">
                  <option value="TRIAL">Пробный</option>
                  <option value="ACTIVE">Активна</option>
                  <option value="EXPIRED">Истекла</option>
                  <option value="BLOCKED">Заблокирована</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="muted">Тариф</span>
                <select name="plan" defaultValue={billingPlans.some((p) => p.code === org.plan) ? org.plan : planLimits.code} className="input mt-1">
                  {billingPlans.map((pl) => (
                    <option key={pl.code} value={pl.code}>
                      {pl.name} ({pl.priceMonthlyRub.toLocaleString("ru-RU")} ₽/мес)
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                <span className="muted">Оплачено до {left !== null ? "(" + left + " дн.)" : ""}</span>
                <input name="paidUntil" type="date" defaultValue={org.paidUntil ? toISODate(org.paidUntil) : ""} className="input mt-1" />
              </label>
              <label className="text-xs">
                <span className="muted">Триал до</span>
                <input name="trialEndsAt" type="date" defaultValue={toISODate(org.trialEndsAt)} className="input mt-1" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs">
                <span className="muted">Модель биллинга</span>
                <select name="billingModel" defaultValue={org.billingModel} className="input mt-1">
                  <option value="SUBSCRIPTION">Подписка</option>
                  <option value="SALES_PERCENT">% с продаж</option>
                  <option value="HYBRID">Гибрид</option>
                </select>
              </label>
              <label className="text-xs">
                <span className="muted">Комиссия с продаж, %</span>
                <input name="salesFeePercent" defaultValue={String(org.salesFeeBps / 100)} className="input mt-1" />
              </label>
            </div>
            <label className="block text-xs">
              <span className="muted">База комиссии ({SALES_FEE_BASE_LABEL[org.salesFeeBase]})</span>
              <select name="salesFeeBase" defaultValue={org.salesFeeBase} className="input mt-1">
                <option value="TOTAL_WITH_MARKUP">Сумма договора с наценкой</option>
                <option value="ITEM_PRICE">Цена товара</option>
                <option value="MARKUP_ONLY">Только наценка</option>
              </select>
            </label>
            <div className="flex flex-wrap gap-4 pt-1 text-xs">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="exchangeEnabled" defaultChecked={org.exchangeEnabled} />
                Доступ к Бирже Мурабаха
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" name="exchangeVerified" defaultChecked={org.exchangeVerified} />
                Верифицирована на бирже
              </label>
            </div>
            <SubmitButton className="btn">Сохранить настройки</SubmitButton>
          </form>
        </Card>

        <Card
          title={"Сотрудники (" + org.users.length + ")"}
          actions={
            <Modal trigger="+ Сотрудник" title={"Новый сотрудник: " + org.name} triggerClass="btn btn-sm">
              <form action={adminCreateUser} className="space-y-3">
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="orgId" value={org.id} />
                <label className="block text-xs">
                  <span className="muted">Имя *</span>
                  <input name="name" required className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">E-mail *</span>
                    <input name="email" type="email" required className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Пароль *</span>
                    <input name="password" type="password" required minLength={6} placeholder="Минимум 6 символов" className="input mt-1" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Телефон</span>
                    <input name="phone" className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Роль</span>
                    <select name="role" defaultValue="MANAGER" className="input mt-1">
                      <option value="OWNER">Владелец</option>
                      <option value="MANAGER">Менеджер</option>
                      <option value="CASHIER">Кассир</option>
                      <option value="COLLECTOR">Взыскатель</option>
                    </select>
                  </label>
                </div>
                <SubmitButton className="btn w-full">Создать сотрудника</SubmitButton>
              </form>
            </Modal>
          }
        >
          {org.users.length === 0 ? (
            <Empty>Сотрудников нет</Empty>
          ) : (
            <div className="space-y-2.5">
              {org.users.map((usr) => (
                <div
                  key={usr.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f8fbf9] px-3.5 py-2.5 text-sm dark:border-emerald-400/12 dark:bg-emerald-950/35"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0f241b] dark:text-white">
                      <span>{usr.name}</span>
                    </div>
                    <div className="muted text-xs">{usr.email}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={usr.active ? "green" : "red"}>{usr.active ? ROLE_LABEL[usr.role] : "Отключён"}</Badge>
                    <Modal trigger="Изм." title={"Сотрудник: " + usr.name} triggerClass="btn-sec btn-sm">
                      <form action={adminUpdateStaffUser.bind(null, usr.id)} className="space-y-3">
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <label className="block text-xs">
                          <span className="muted">Роль</span>
                          <select name="role" defaultValue={usr.role} className="input mt-1">
                            <option value="OWNER">Владелец</option>
                            <option value="MANAGER">Менеджер</option>
                            <option value="CASHIER">Кассир</option>
                            <option value="COLLECTOR">Сборщик</option>
                          </select>
                        </label>
                        <label className="block text-xs">
                          <span className="muted">Сброс пароля (необязательно)</span>
                          <input name="newPassword" type="password" placeholder="Минимум 6 символов" className="input mt-1" />
                        </label>
                        <label className="flex items-center gap-2 text-xs">
                          <input type="checkbox" name="active" defaultChecked={usr.active} /> Аккаунт активен
                        </label>
                        <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                      </form>
                    </Modal>
                    <form action={adminDeleteUser.bind(null, usr.id, returnTo)}>
                      <SubmitButton className="btn-danger btn-sm" confirm={"Удалить сотрудника " + usr.name + " (" + usr.email + ")?"}>
                        Удалить
                      </SubmitButton>
                    </form>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Cashboxes, Investors, Suppliers */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={"Кассы (" + org.cashboxes.length + ")"}>
          {org.cashboxes.length === 0 ? (
            <Empty>Касс нет</Empty>
          ) : (
            <div className="space-y-2 text-sm">
              {org.cashboxes.map((cb) => (
                <div key={cb.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{cb.name}</div>
                    {cb.responsible && <div className="muted text-xs">{cb.responsible.name}</div>}
                  </div>
                  <Money v={balMap.get(cb.id) ?? 0} className="font-semibold" />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={"Инвесторы (" + org._count.investors + ")"}>
          {org.investors.length === 0 ? (
            <Empty>Инвесторов нет</Empty>
          ) : (
            <div className="space-y-2 text-sm">
              {org.investors.map((inv) => (
                <div key={inv.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="min-w-0">
                    <div className="truncate font-medium">{inv.name}</div>
                    <div className="muted text-xs">{inv.phone ? formatPhone(inv.phone) : "Без телефона"}</div>
                  </div>
                  <Badge tone="slate">Доля {formatBp(inv.profitShareBp)}</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={"Поставщики (" + org._count.suppliers + ")"}>
          {org.suppliers.length === 0 ? (
            <Empty>Поставщиков нет</Empty>
          ) : (
            <div className="space-y-2 text-sm">
              {org.suppliers.map((sup) => (
                <div key={sup.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="truncate font-medium">{sup.name}</div>
                  <span className="muted text-xs">{sup.phone ? formatPhone(sup.phone) : "—"}</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Subscription Invoices */}
      <Card
        title={"Счета на подписку (" + invoices.length + ")"}
        actions={
          <Link href={"/admin/billing?tab=invoices&orgId=" + org.id} className="btn btn-sm">
            + Выставить счёт
          </Link>
        }
      >
        {invoices.length === 0 ? (
          <Empty>Счетов на подписку для этой компании пока нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Номер</th>
                <th>Тариф</th>
                <th>Период</th>
                <th>Сумма</th>
                <th>Способ</th>
                <th>Статус</th>
                <th>Дата</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const pl = billingPlans.find((p) => p.code === inv.planCode.toLowerCase());
                return (
                  <tr key={inv.id}>
                    <td className="font-mono text-xs font-semibold">{inv.number}</td>
                    <td className="text-xs">{pl ? pl.name : inv.planCode}</td>
                    <td className="text-xs tabular-nums">{inv.periodMonths} мес.</td>
                    <td className="font-semibold tabular-nums whitespace-nowrap">
                      {inv.amountRub.toLocaleString("ru-RU")} ₽
                    </td>
                    <td className="text-xs">{inv.paymentMethod ?? "—"}</td>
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
                    <td className="text-right">
                      {inv.status === "PENDING" && (
                        <div className="flex justify-end gap-1.5">
                          <form action={adminMarkInvoicePaid.bind(null, inv.id, returnTo)}>
                            <SubmitButton className="btn btn-sm">Оплачено</SubmitButton>
                          </form>
                          <form action={adminCancelInvoice.bind(null, inv.id, returnTo)}>
                            <SubmitButton className="btn-sec btn-sm" confirm={"Отменить счёт " + inv.number + "?"}>
                              Отменить
                            </SubmitButton>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Platform Fees */}
      <Card title={"Начисления комиссий платформы (" + fees.length + ")"}>
        {fees.length === 0 ? (
          <Empty>Начислений комиссий пока нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Сделка</th>
                <th>База</th>
                <th>Ставка</th>
                <th>Комиссия</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {fees.map((fee) => (
                <tr key={fee.id}>
                  <td className="text-xs">{formatDate(fee.createdAt)}</td>
                  <td className="text-xs">
                    {fee.deal ? (
                      <>
                        <span className="font-mono font-semibold">{fee.deal.code}</span> · {fee.deal.itemName}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td><Money v={fee.baseAmount} /></td>
                  <td className="text-xs">{formatBp(fee.feeBps)}</td>
                  <td><Money v={fee.feeAmount} className="font-semibold" /></td>
                  <td>
                    <Badge tone={fee.status === "PAID" ? "green" : fee.status === "WAIVED" ? "slate" : "amber"}>
                      {PLATFORM_FEE_STATUS_LABEL[fee.status]}
                    </Badge>
                  </td>
                  <td className="text-right">
                    {fee.status === "UNPAID" && (
                      <div className="flex justify-end gap-1.5">
                        <form action={adminUpdateFeeStatus.bind(null, fee.id, "PAID", returnTo)}>
                          <SubmitButton className="btn btn-sm">Оплачено</SubmitButton>
                        </form>
                        <form action={adminUpdateFeeStatus.bind(null, fee.id, "WAIVED", returnTo)}>
                          <SubmitButton className="btn-sec btn-sm">Списать</SubmitButton>
                        </form>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>

      {/* Recent Contracts & Murabaha Deals */}
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={"Последние договоры (" + org._count.contracts + ")"}>
          {recentContracts.length === 0 ? (
            <Empty>Договоров пока нет</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>№</th>
                  <th>Клиент / товар</th>
                  <th>Сумма</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {recentContracts.map((c) => (
                  <tr key={c.id}>
                    <td className="font-mono text-xs">{org.contractPrefix + c.number}</td>
                    <td className="text-xs">
                      <div className="font-semibold">{c.client.fullName}</div>
                      <div className="muted">{c.productName} · {c.termMonths} мес.</div>
                    </td>
                    <td><Money v={c.total} className="font-semibold" /></td>
                    <td>
                      <Badge tone={c.status === "ACTIVE" ? "green" : c.status === "CLOSED" ? "blue" : "red"}>
                        {c.status === "ACTIVE" ? "Активен" : c.status === "CLOSED" ? "Закрыт" : "Отменён"}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card title={"Сделки Мурабаха (" + murabahaDeals.length + ")"}>
          {murabahaDeals.length === 0 ? (
            <Empty>Сделок Мурабаха с этой компанией нет</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Код</th>
                  <th>Товар</th>
                  <th>Цена</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {murabahaDeals.map((d) => (
                  <tr key={d.id}>
                    <td className="font-mono text-xs font-semibold">{d.code}</td>
                    <td className="text-xs">
                      <div className="font-semibold">{d.itemName}</div>
                      <div className="muted">{d.buyerFullName} · {d.city}</div>
                    </td>
                    <td><Money v={d.itemPrice} className="font-semibold" /></td>
                    <td>
                      <Badge tone={P2P_DEAL_STATUS_TONE[d.status]}>{P2P_DEAL_STATUS_LABEL[d.status]}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>

      {/* Recent Payments, Clients, Audit */}
      <div className="grid gap-4 xl:grid-cols-3">
        <Card title={"Последние оплаты (" + org._count.payments + ")"}>
          {recentPayments.length === 0 ? (
            <Empty>Оплат нет</Empty>
          ) : (
            <div className="space-y-2 text-xs">
              {recentPayments.map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{p.contract.client.fullName}</div>
                    <div className="muted">
                      {org.contractPrefix + p.contract.number} · {formatDate(p.date)}
                      {p.cashbox ? " · " + p.cashbox.name : ""}
                    </div>
                  </div>
                  <Money v={p.amount} className="font-semibold text-[#148f47] dark:text-emerald-400" />
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title={"Новые клиенты (" + org._count.clients + ")"}>
          {recentClients.length === 0 ? (
            <Empty>Клиентов нет</Empty>
          ) : (
            <div className="space-y-2 text-xs">
              {recentClients.map((cl) => (
                <div key={cl.id} className="flex items-center justify-between gap-2 rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{cl.fullName}</div>
                    <div className="muted">{formatPhone(cl.phone)}</div>
                  </div>
                  <Badge tone="slate">{cl._count.contracts} дог.</Badge>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Последние события компании">
          {auditLogs.length === 0 ? (
            <Empty>Событий нет</Empty>
          ) : (
            <div className="space-y-2 text-xs">
              {auditLogs.slice(0, 12).map((a) => (
                <div key={a.id} className="rounded-2xl bg-[#f7fbf8] px-3 py-2 dark:bg-emerald-950/35">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold">{ACTION_LABEL[a.action] ?? a.action}</span>
                    <span className="muted shrink-0">{formatDateTime(a.createdAt)}</span>
                  </div>
                  {a.user?.name && <div className="muted mt-0.5">{a.user.name}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
