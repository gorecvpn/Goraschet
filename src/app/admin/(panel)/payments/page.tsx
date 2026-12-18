import Link from "next/link";
import type { PaymentKind, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SectionTabs } from "@/components/SectionTabs";
import { SubmitButton } from "@/components/SubmitButton";
import { AdminAcceptPaymentForm } from "@/components/AdminAcceptPaymentForm";
import { adminCreatePayment, adminDeletePayment } from "../../actions";
import { addDays, formatDate, toISODate, todayDate } from "@/lib/dates";
import { formatRub, overdueInfo } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import {
  buildTelegramPhoneUrl,
  buildWhatsAppUrl,
  formatRubPlain,
  getClientDisplayName,
  pickReminderTemplate,
  renderReminderTemplate,
} from "@/lib/remindersPure";

export const metadata = { title: "Оплаты и должники" };

const PAYMENT_KIND_LABEL: Record<PaymentKind, string> = {
  REGULAR: "Плановый платёж",
  EARLY_PAYOFF: "Досрочное погашение",
  DOWN_PAYMENT: "Первый взнос",
  MIGRATED: "Перенесённый платёж",
};

export default async function AdminPaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string; q?: string; period?: string; tab?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "contracts.read")) {
    return <AdminForbidden role={admin.role} section="Оплаты и должники" />;
  }

  const canWrite = hasAdminPermission(admin.role, "companies.write");
  const canDelete = hasAdminPermission(admin.role, "companies.delete");

  const orgId = (sp.orgId ?? "").trim();
  const q = (sp.q ?? "").trim();
  const period = sp.period === "7d" || sp.period === "30d" || sp.period === "90d" || sp.period === "all" ? sp.period : "30d";
  const today = todayDate();
  const todayIso = toISODate(today);

  const periodSince =
    period === "7d"
      ? addDays(today, -7)
      : period === "30d"
        ? addDays(today, -30)
        : period === "90d"
          ? addDays(today, -90)
          : null;

  const returnParams = new URLSearchParams();
  if (orgId) returnParams.set("orgId", orgId);
  if (q) returnParams.set("q", q);
  if (period !== "30d") returnParams.set("period", period);
  const returnTo = "/admin/payments" + (returnParams.toString() ? "?" + returnParams.toString() : "");

  const paymentWhere: Prisma.PaymentWhereInput = {
    contract: { status: { not: "CANCELLED" } },
    ...(orgId ? { orgId } : {}),
    ...(periodSince ? { date: { gte: periodSince } } : {}),
    ...(q
      ? {
          OR: [
            { note: { contains: q, mode: "insensitive" } },
            { contract: { client: { fullName: { contains: q, mode: "insensitive" } } } },
            { contract: { client: { phone: { contains: q.replace(/\D/g, "") || q, mode: "insensitive" } } } },
            { contract: { productName: { contains: q, mode: "insensitive" } } },
            { org: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [orgs, payments, paymentAgg, activeContracts, activeCashboxes] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.payment.findMany({
      where: paymentWhere,
      include: {
        org: { select: { id: true, name: true, contractPrefix: true } },
        cashbox: { select: { name: true } },
        contract: {
          select: {
            id: true,
            number: true,
            productName: true,
            client: { select: { fullName: true, phone: true } },
          },
        },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 250,
    }),
    prisma.payment.aggregate({
      where: paymentWhere,
      _sum: { amount: true },
      _count: { id: true },
    }),
    prisma.contract.findMany({
      where: {
        status: "ACTIVE",
        ...(orgId ? { orgId } : {}),
      },
      include: {
        org: {
          select: {
            id: true,
            name: true,
            contractPrefix: true,
            reminderTemplateOverdue: true,
          },
        },
        client: { select: { fullName: true, phone: true } },
        schedule: { select: { dueDate: true, amount: true, paidAmount: true }, orderBy: { dueDate: "asc" } },
      },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
    canWrite
      ? prisma.cashbox.findMany({
          where: { archived: false, ...(orgId ? { orgId } : {}) },
          select: { id: true, orgId: true, name: true },
          orderBy: { name: "asc" },
        })
      : Promise.resolve([]),
  ]);

  const contractOptions = activeContracts
    .map((c) => {
      const info = overdueInfo(c.schedule, today);
      return {
        id: c.id,
        orgId: c.orgId,
        orgName: c.org.name,
        remaining: info.remaining,
        remainingRub: formatRubPlain(info.remaining),
        label:
          "[" +
          c.org.name +
          "] №" +
          c.org.contractPrefix +
          c.number +
          " — " +
          c.client.fullName +
          " (ост. " +
          formatRubPlain(info.remaining) +
          " ₽)",
      };
    })
    .filter((c) => c.remaining > 0);

  const qLower = q.toLowerCase();
  const debtors = activeContracts
    .map((c) => {
      const info = overdueInfo(c.schedule, today);
      const firstOverdueItem = c.schedule.find((s) => s.dueDate < today && s.paidAmount < s.amount);
      return {
        contract: c,
        overdueAmount: info.overdueAmount,
        overdueDays: info.overdueDays,
        remaining: info.remaining,
        firstOverdueDate: firstOverdueItem?.dueDate ?? today,
      };
    })
    .filter((d) => d.overdueAmount > 0)
    .filter((d) => {
      if (!qLower) return true;
      return (
        d.contract.client.fullName.toLowerCase().includes(qLower) ||
        d.contract.client.phone.includes(q.replace(/\D/g, "") || qLower) ||
        d.contract.productName.toLowerCase().includes(qLower) ||
        d.contract.org.name.toLowerCase().includes(qLower) ||
        String(d.contract.number).includes(qLower)
      );
    })
    .sort((a, b) => b.overdueDays - a.overdueDays || b.overdueAmount - a.overdueAmount);

  const totalPaymentsAmount = paymentAgg._sum.amount ?? 0;
  const totalPaymentsCount = paymentAgg._count.id;
  const avgPayment = totalPaymentsCount > 0 ? Math.round(totalPaymentsAmount / totalPaymentsCount) : 0;
  const totalOverdueAmount = debtors.reduce((s, d) => s + d.overdueAmount, 0);
  const selectedOrgName = orgId ? orgs.find((o) => o.id === orgId)?.name : null;

  const paymentsTabContent = (
    <Card title={"Журнал оплат (" + payments.length + " из " + totalPaymentsCount + ")"}>
      {payments.length === 0 ? (
        <Empty>Оплат за выбранный период не найдено.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Дата</th>
              <th>Компания</th>
              <th>Договор и клиент</th>
              <th>Касса</th>
              <th className="text-right">Сумма</th>
              <th>Тип и заметка</th>
              <th className="text-right">Действия</th>
            </tr>
          </thead>
          <tbody>
            {payments.map((p) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap tabular-nums">{formatDate(p.date)}</td>
                <td>
                  <Link
                    href={"/admin/companies/" + p.org.id}
                    className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                  >
                    {p.org.name}
                  </Link>
                </td>
                <td>
                  <div className="font-semibold text-[#0d2118] dark:text-white">
                    №{p.org.contractPrefix}
                    {p.contract.number} · {p.contract.client.fullName}
                  </div>
                  <div className="muted text-xs">
                    {p.contract.productName} · {formatPhone(p.contract.client.phone)}
                  </div>
                </td>
                <td>{p.cashbox?.name ?? <span className="muted">—</span>}</td>
                <td className="whitespace-nowrap text-right tabular-nums">
                  <Money v={p.amount} className="font-semibold text-emerald-700 dark:text-emerald-300" />
                </td>
                <td>
                  <Badge tone={p.kind === "EARLY_PAYOFF" ? "blue" : "green"}>{PAYMENT_KIND_LABEL[p.kind]}</Badge>
                  {p.note && <div className="muted mt-0.5 text-xs">{p.note}</div>}
                </td>
                <td className="text-right">
                  <div className="flex flex-wrap justify-end gap-1.5">
                    <Link href={"/payments/" + p.id + "/receipt"} target="_blank" className="btn-sec btn-sm">
                      Чек
                    </Link>
                    {canDelete && (
                      <Modal trigger="Удалить" title="Удалить оплату" triggerClass="btn-danger btn-sm">
                        <form action={adminDeletePayment.bind(null, p.id, returnTo)} className="space-y-3">
                          <p className="text-sm">
                            Удалить оплату на сумму <b>{formatRub(p.amount)}</b> по договору{" "}
                            <b>
                              №{p.org.contractPrefix}
                              {p.contract.number}
                            </b>{" "}
                            ({p.contract.client.fullName})?
                          </p>
                          <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                            Связанная операция в кассе будет удалена, а график платежей и остаток по договору
                            пересчитаются автоматически.
                          </p>
                          <SubmitButton className="btn-danger w-full">Удалить и пересчитать</SubmitButton>
                        </form>
                      </Modal>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </Card>
  );

  const debtorsTabContent = (
    <Card
      title={"Должники по всем компаниям (" + debtors.length + ")"}
      actions={<Badge tone="green">0% пеней и штрафов · халяль</Badge>}
    >
      {debtors.length === 0 ? (
        <Empty>Просроченных договоров по заданным параметрам нет.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <th>Компания</th>
              <th>Клиент и телефон</th>
              <th>Договор</th>
              <th className="text-right">Просрочено</th>
              <th className="text-right">Дней</th>
              <th className="text-right">Остаток</th>
              <th className="text-right">Связь</th>
            </tr>
          </thead>
          <tbody>
            {debtors.map((d) => {
              const template = pickReminderTemplate(d.contract.org, "GENTLE_OVERDUE");
              const reminderText = renderReminderTemplate(template, {
                client: getClientDisplayName(d.contract.client.fullName),
                product: d.contract.productName,
                amount: formatRubPlain(d.overdueAmount),
                date: formatDate(d.firstOverdueDate),
                remaining: formatRubPlain(d.remaining),
                company: d.contract.org.name,
              });
              const waUrl = buildWhatsAppUrl(d.contract.client.phone, reminderText);
              const tgUrl = buildTelegramPhoneUrl(d.contract.client.phone, reminderText);
              return (
                <tr key={d.contract.id}>
                  <td>
                    <Link
                      href={"/admin/companies/" + d.contract.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {d.contract.org.name}
                    </Link>
                  </td>
                  <td>
                    <div className="font-semibold text-[#0d2118] dark:text-white">{d.contract.client.fullName}</div>
                    <div className="muted text-xs tabular-nums">{formatPhone(d.contract.client.phone)}</div>
                  </td>
                  <td>
                    <Link
                      href={
                        "/admin/contracts?orgId=" +
                        d.contract.org.id +
                        "&q=" +
                        encodeURIComponent(String(d.contract.number))
                      }
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      №{d.contract.org.contractPrefix}
                      {d.contract.number}
                    </Link>
                    <div className="muted text-xs">{d.contract.productName}</div>
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={d.overdueAmount} className="font-semibold text-rose-600 dark:text-rose-400" />
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Badge tone={d.overdueDays >= 30 ? "red" : "amber"}>{d.overdueDays} дн.</Badge>
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={d.remaining} />
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      <a href={waUrl} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
                        WhatsApp
                      </a>
                      <a href={tgUrl} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
                        Telegram
                      </a>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
    </Card>
  );

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Оплаты и должники"
        subtitle={
          selectedOrgName
            ? "Поступления и контроль просрочек компании «" + selectedOrgName + "»"
            : "Сквозной контроль оплат и мягкая работа с должниками по всем компаниям (0% штрафов)"
        }
        actions={
          canWrite ? (
            <Modal trigger="+ Принять оплату" title="Принять оплату по договору" triggerClass="btn btn-sm">
              <AdminAcceptPaymentForm
                action={adminCreatePayment}
                contracts={contractOptions}
                cashboxes={activeCashboxes}
                todayIso={todayIso}
                returnTo={returnTo}
              />
            </Modal>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Оплат за период"
          value={formatRub(totalPaymentsAmount)}
          hint={totalPaymentsCount + " платежей"}
          accent="mint"
        />
        <Stat label="Средний платёж" value={formatRub(avgPayment)} hint="По текущей выборке" accent="sky" />
        <Stat
          label="Должников сейчас"
          value={debtors.length}
          hint="Активных договоров с просрочкой"
          tone={debtors.length > 0 ? "warn" : "good"}
        />
        <Stat
          label="Просрочено всего"
          value={formatRub(totalOverdueAmount)}
          hint="Без пеней и штрафов (халяль)"
          tone={totalOverdueAmount > 0 ? "bad" : "good"}
        />
      </div>

      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select name="orgId" defaultValue={orgId} className="inp w-full sm:w-56">
            <option value="">Все компании</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select name="period" defaultValue={period} className="inp w-full sm:w-44">
            <option value="7d">За 7 дней</option>
            <option value="30d">За 30 дней</option>
            <option value="90d">За 90 дней</option>
            <option value="all">За всё время</option>
          </select>
          <input
            name="q"
            defaultValue={q}
            placeholder="Поиск: клиент, телефон, товар, заметка..."
            className="inp min-w-[200px] flex-1"
          />
          <button type="submit" className="btn btn-sm">
            Применить
          </button>
          {(orgId || q || period !== "30d") && (
            <Link href="/admin/payments" className="btn-sec btn-sm">
              Сбросить
            </Link>
          )}
        </form>
      </Card>

      <SectionTabs
        ariaLabel="Разделы оплат и должников"
        initialTab={sp.tab}
        defaultTab="payments"
        tabs={[
          { id: "payments", label: "Оплаты", badge: totalPaymentsCount, content: paymentsTabContent },
          { id: "debtors", label: "Должники", badge: debtors.length, content: debtorsTabContent },
        ]}
      />
    </div>
  );
}
