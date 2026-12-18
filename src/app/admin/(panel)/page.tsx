import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { BarChart } from "@/components/BarChart";
import { daysLeft, effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { getPlanMap } from "@/lib/billing";
import { getPlan } from "@/lib/plans";
import { ACTION_LABEL } from "@/lib/audit";
import { formatDateTime, todayDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { formatPublicId, formatRuPhone } from "@/lib/p2p";

export const metadata = { title: "Дашборд" };

const MONTH_SHORT = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];

function monthKey(d: Date) {
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
}

function last6Months(now: Date) {
  const res: { key: string; label: string; start: Date }[] = [];
  for (let i = 5; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    res.push({
      key: monthKey(start),
      label: MONTH_SHORT[start.getUTCMonth()] + " " + String(start.getUTCFullYear()).slice(-2),
      start,
    });
  }
  return res;
}

export default async function AdminDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  await requirePlatformAdmin();

  const now = new Date();
  const today = todayDate();
  const months = last6Months(now);
  const since6m = months[0].start;

  const [
    planMap,
    orgs,
    contractAgg,
    activeContractsCount,
    paymentsAgg,
    overdueItems,
    peopleTotal,
    peopleVerified,
    pendingPeople,
    dealsTotal,
    activeDealsCount,
    completedDealsAgg,
    feeGroups,
    recentContracts6m,
    recentPayments6m,
    recentFees6m,
    recentAudit,
    clientsTotal,
    investorsTotal,
    cashTxAgg,
    unreadMessages,
  ] = await Promise.all([
    getPlanMap(),
    prisma.organization.findMany({
      include: {
        _count: { select: { clients: true, contracts: true, users: true } },
        contracts: { where: { status: "ACTIVE" }, select: { total: true } },
        selectedP2pDeals: { where: { status: "COMPLETED" }, select: { itemPrice: true } },
        platformFees: { select: { status: true, feeAmount: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.contract.aggregate({ where: { status: { not: "CANCELLED" } }, _count: { id: true }, _sum: { total: true, price: true, markup: true } }),
    prisma.contract.count({ where: { status: "ACTIVE" } }),
    prisma.payment.aggregate({ where: { contract: { status: { not: "CANCELLED" } } }, _count: { id: true }, _sum: { amount: true } }),
    prisma.scheduleItem.findMany({
      where: {
        dueDate: { lt: today },
        contract: { status: "ACTIVE" },
      },
      select: { amount: true, paidAmount: true },
    }),
    prisma.personAccount.count(),
    prisma.personAccount.count({ where: { verificationStatus: "VERIFIED" } }),
    prisma.personAccount.findMany({
      where: { verificationStatus: "PENDING" },
      select: { id: true, publicId: true, fullName: true, phone: true, city: true, updatedAt: true },
      orderBy: { updatedAt: "asc" },
      take: 6,
    }),
    prisma.p2pDeal.count(),
    prisma.p2pDeal.count({
      where: { status: { in: ["WAITING_SELLER", "OPEN_FOR_OFFERS", "COMPANY_SELECTED"] } },
    }),
    prisma.p2pDeal.aggregate({
      where: { status: "COMPLETED" },
      _count: { id: true },
      _sum: { itemPrice: true },
    }),
    prisma.platformFeeAccrual.groupBy({
      by: ["status"],
      _count: { id: true },
      _sum: { feeAmount: true },
    }),
    prisma.contract.findMany({
      where: { createdAt: { gte: since6m }, status: { not: "CANCELLED" } },
      select: { createdAt: true, total: true },
    }),
    prisma.payment.findMany({
      where: { date: { gte: since6m }, contract: { status: { not: "CANCELLED" } } },
      select: { date: true, amount: true },
    }),
    prisma.platformFeeAccrual.findMany({
      where: { createdAt: { gte: since6m } },
      select: { createdAt: true, feeAmount: true, status: true },
    }),
    prisma.auditLog.findMany({
      include: {
        org: { select: { name: true } },
        user: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.client.count(),
    prisma.investor.count({ where: { archived: false } }),
    prisma.cashTransaction.aggregate({ where: { cashbox: { archived: false } }, _sum: { amount: true } }),
    prisma.clientMessage.count({ where: { fromClient: true, readAt: null } }),
  ]);

  // Companies breakdown
  const orgStates = orgs.map((o) => ({ o, st: effectiveStatus(o, now), left: daysLeft(o, now) }));
  const activeOrgs = orgStates.filter((x) => x.st === "ACTIVE").length;
  const trialOrgs = orgStates.filter((x) => x.st === "TRIAL").length;
  const exchangeOrgs = orgs.filter((o) => o.exchangeEnabled).length;
  const expiringOrgs = orgStates
    .filter((x) => x.left !== null && x.left <= 14 && (x.st === "TRIAL" || x.st === "ACTIVE"))
    .sort((a, b) => (a.left ?? 99) - (b.left ?? 99));

  const resolvePlan = (code: string) => {
    const key = (code || "business").trim().toLowerCase();
    const dbPlan = planMap.get(key === "start" ? "standard" : key) ?? planMap.get(key);
    if (dbPlan) return { name: dbPlan.name, priceRub: dbPlan.priceMonthlyRub };
    const fb = getPlan(code);
    return { name: fb.name, priceRub: fb.priceRub };
  };

  // Platform revenue (MRR estimate in kopecks + fees)
  const mrrKopecks = orgStates
    .filter((x) => x.st === "ACTIVE" && x.o.billingModel !== "SALES_PERCENT")
    .reduce((sum, x) => sum + resolvePlan(x.o.plan).priceRub * 100, 0);

  const paidFees = feeGroups.find((g) => g.status === "PAID")?._sum.feeAmount ?? 0;
  const unpaidFees = feeGroups.find((g) => g.status === "UNPAID")?._sum.feeAmount ?? 0;
  const unpaidFeesCount = feeGroups.find((g) => g.status === "UNPAID")?._count.id ?? 0;

  // Overdue calculations
  let overdueCount = 0;
  let overdueAmount = 0;
  for (const it of overdueItems) {
    const diff = it.amount - it.paidAmount;
    if (diff > 0) {
      overdueCount++;
      overdueAmount += diff;
    }
  }

  // 6-month charts
  const volumeChart = months.map((m) => {
    const contractsSum = recentContracts6m
      .filter((c) => monthKey(c.createdAt) === m.key)
      .reduce((a, b) => a + b.total, 0);
    const paymentsSum = recentPayments6m
      .filter((p) => monthKey(p.date) === m.key)
      .reduce((a, b) => a + b.amount, 0);
    return { label: m.label, values: [contractsSum, paymentsSum] };
  });

  const feeChart = months.map((m) => {
    const accrued = recentFees6m
      .filter((f) => monthKey(f.createdAt) === m.key)
      .reduce((a, b) => a + b.feeAmount, 0);
    const paid = recentFees6m
      .filter((f) => monthKey(f.createdAt) === m.key && f.status === "PAID")
      .reduce((a, b) => a + b.feeAmount, 0);
    return { label: m.label, values: [accrued, paid] };
  });

  // Top companies by active portfolio + Murabaha buyout
  const topCompanies = [...orgs]
    .map((o) => ({
      id: o.id,
      name: o.name,
      plan: resolvePlan(o.plan).name,
      st: effectiveStatus(o, now),
      contractsCount: o._count.contracts,
      activePortfolio: o.contracts.reduce((a, b) => a + b.total, 0),
      dealsCount: o.selectedP2pDeals.length,
      buyoutSum: o.selectedP2pDeals.reduce((a, b) => a + b.itemPrice, 0),
      unpaidFees: o.platformFees.filter((f) => f.status === "UNPAID").reduce((a, b) => a + b.feeAmount, 0),
    }))
    .sort((a, b) => b.activePortfolio + b.buyoutSum - (a.activePortfolio + a.buyoutSum))
    .slice(0, 8);

  const pendingPeopleTotal = await prisma.personAccount.count({ where: { verificationStatus: "PENDING" } });

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Панель управления ГораСчёт"
        subtitle="Сводка по всей платформе: компании, доходы, портфель рассрочки, сделки Мурабаха и верификация"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/companies" className="btn-sec btn-sm">
              CSV компаний
            </a>
            <a href="/api/admin/export/fees" className="btn-sec btn-sm">
              CSV комиссий
            </a>
            <Link href="/admin/companies" className="btn btn-sm">
              Все компании
            </Link>
          </div>
        }
      />

      {/* Primary KPI Grid */}
      <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Компании на платформе"
          value={orgs.length}
          hint={
            <>
              Активных: <b>{activeOrgs}</b> · Триал: <b>{trialOrgs}</b> · Биржа: <b>{exchangeOrgs}</b>
            </>
          }
          accent="mint"
          href="/admin/companies"
        />
        <Stat
          label="Доход платформы"
          value={formatRub(mrrKopecks + paidFees)}
          hint={
            <>
              MRR подписок: <b>{formatRub(mrrKopecks)}</b> · Комиссии оплачено: <b>{formatRub(paidFees)}</b> · К оплате:{" "}
              <b className="text-amber-600 dark:text-amber-400">{formatRub(unpaidFees)}</b>
            </>
          }
          tone="good"
          accent="sky"
          href="/admin/revenue"
        />
        <Stat
          label="Портфель рассрочки"
          value={formatRub(contractAgg._sum.total ?? 0)}
          hint={
            <>
              Договоров: <b>{contractAgg._count.id}</b> (акт. <b>{activeContractsCount}</b>) · Собрано:{" "}
              <b>{formatRub(paymentsAgg._sum.amount ?? 0)}</b> · Просрочка:{" "}
              <b className={overdueAmount > 0 ? "text-rose-600 dark:text-rose-400" : ""}>{formatRub(overdueAmount)}</b>
            </>
          }
          accent="lavender"
          href="/admin/contracts"
        />
        <Stat
          label="Сделки Мурабаха"
          value={dealsTotal}
          hint={
            <>
              Активных: <b>{activeDealsCount}</b> · Выкуп:{" "}
              <b>{formatRub(completedDealsAgg._sum.itemPrice ?? 0)}</b> · Физлиц: <b>{peopleTotal}</b> (вериф.{" "}
              <b>{peopleVerified}</b>)
            </>
          }
          accent="peach"
          href="/admin/deals"
        />
      </div>

      {/* Secondary System Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Клиентов в базе"
          value={clientsTotal}
          hint="По всем компаниям"
          href="/admin/clients"
        />
        <Stat
          label="Остаток в кассах"
          value={formatRub(cashTxAgg._sum.amount ?? 0)}
          hint={"Инвесторов: " + investorsTotal}
          href="/admin/finance#cashboxes"
        />
        <Stat
          label="Просрочено платежей"
          value={formatRub(overdueAmount)}
          hint={overdueCount + " позиций графика"}
          tone={overdueAmount > 0 ? "bad" : "good"}
          href="/admin/payments#debtors"
        />
        <Stat
          label="Новые обращения"
          value={unreadMessages}
          hint="Непрочитанные сообщения клиентов"
          href="/admin/finance#reminders"
        />
      </div>

      {/* Action Center */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card
          title="Ждут верификации паспорта"
          actions={
            <Link href="/admin/people?f=pending" className="btn-sec btn-sm">
              Все ({pendingPeopleTotal})
            </Link>
          }
        >
          {pendingPeople.length === 0 ? (
            <div className="muted text-sm">Очередь проверки паспортов пуста.</div>
          ) : (
            <div className="space-y-2">
              {pendingPeople.map((p) => (
                <Link
                  key={p.id}
                  href={"/admin/people?f=pending&q=" + encodeURIComponent(p.publicId)}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.06] bg-[#f7fbf8] px-3 py-2 text-sm transition hover:bg-[#edf7f0] dark:border-emerald-400/10 dark:bg-emerald-950/35 dark:hover:bg-emerald-950/60"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#0f241b] dark:text-white">
                      {p.fullName || "Без имени"}
                    </div>
                    <div className="muted truncate text-xs">
                      ID {formatPublicId(p.publicId)} · {formatRuPhone(p.phone)}
                      {p.city ? " · " + p.city : ""}
                    </div>
                  </div>
                  <Badge tone="amber">Проверить</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Неоплаченные комиссии"
          actions={
            <Link href="/admin/revenue?status=UNPAID" className="btn-sec btn-sm">
              Открыть
            </Link>
          }
        >
          <div className="space-y-3">
            <div className="flex items-baseline justify-between gap-2">
              <span className="muted text-sm">К получению</span>
              <span className="text-xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                <Money v={unpaidFees} />
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="muted">Неоплаченных начислений</span>
              <span className="font-semibold tabular-nums">{unpaidFeesCount}</span>
            </div>
            <div className="flex items-baseline justify-between gap-2 text-sm">
              <span className="muted">Уже оплачено за всё время</span>
              <span className="font-semibold text-[#148f47] dark:text-emerald-400">
                <Money v={paidFees} />
              </span>
            </div>
            <Link href="/admin/revenue?status=UNPAID" className="btn-sec btn-sm w-full justify-center">
              Перейти к комиссиям →
            </Link>
          </div>
        </Card>

        <Card
          title="Истекающие подписки (14 дн.)"
          actions={
            <Link href="/admin/companies?f=expiring" className="btn-sec btn-sm">
              Все ({expiringOrgs.length})
            </Link>
          }
        >
          {expiringOrgs.length === 0 ? (
            <div className="muted text-sm">В ближайшие 14 дней истекающих подписок нет.</div>
          ) : (
            <div className="space-y-2">
              {expiringOrgs.slice(0, 5).map(({ o, st, left }) => (
                <Link
                  key={o.id}
                  href={"/admin/companies/" + o.id}
                  className="flex items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.06] bg-[#f7fbf8] px-3 py-2 text-sm transition hover:bg-[#edf7f0] dark:border-emerald-400/10 dark:bg-emerald-950/35 dark:hover:bg-emerald-950/60"
                >
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-[#0f241b] dark:text-white">{o.name}</div>
                    <div className="muted text-xs">
                      {resolvePlan(o.plan).name} · {STATUS_LABEL[st]}
                    </div>
                  </div>
                  <Badge tone={(left ?? 0) <= 3 ? "red" : "amber"}>{left} дн.</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* 6-month charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Объём платформы за 6 месяцев">
          <BarChart
            data={volumeChart}
            series={[
              { name: "Новые договоры", color: "#19b965" },
              { name: "Принято оплат", color: "#3b82f6" },
            ]}
          />
        </Card>
        <Card title="Комиссии платформы за 6 месяцев">
          <BarChart
            data={feeChart}
            series={[
              { name: "Начислено", color: "#19b965" },
              { name: "Оплачено", color: "#f59e0b" },
            ]}
          />
        </Card>
      </div>

      {/* Top Companies & Recent Audit */}
      <div className="grid gap-4 xl:grid-cols-5">
        <Card
          title="Топ компаний по объёму"
          className="xl:col-span-3"
          actions={
            <Link href="/admin/companies" className="btn-sec btn-sm">
              Все компании
            </Link>
          }
        >
          {topCompanies.length === 0 ? (
            <Empty>Компаний пока нет</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Компания</th>
                  <th>Тариф</th>
                  <th>Договоры</th>
                  <th>Активный портфель</th>
                  <th>Мурабаха</th>
                </tr>
              </thead>
              <tbody>
                {topCompanies.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link href={"/admin/companies/" + c.id} className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                        {c.name}
                      </Link>
                    </td>
                    <td>
                      <Badge tone={c.st === "ACTIVE" ? "green" : c.st === "TRIAL" ? "blue" : "red"}>
                        {c.plan}
                      </Badge>
                    </td>
                    <td className="tabular-nums">{c.contractsCount}</td>
                    <td>
                      <Money v={c.activePortfolio} className="font-semibold" />
                    </td>
                    <td className="text-xs">
                      {c.dealsCount > 0 ? (
                        <>
                          {c.dealsCount} шт. · <Money v={c.buyoutSum} />
                        </>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>

        <Card
          title="Последние события"
          className="xl:col-span-2"
          actions={
            <Link href="/admin/system" className="btn-sec btn-sm">
              Весь журнал
            </Link>
          }
        >
          {recentAudit.length === 0 ? (
            <Empty>Событий пока нет</Empty>
          ) : (
            <div className="space-y-2.5">
              {recentAudit.map((a) => (
                <div
                  key={a.id}
                  className="rounded-2xl border border-[#0f2d1e]/[0.06] bg-[#f8fbf9] px-3 py-2 text-xs dark:border-emerald-400/10 dark:bg-emerald-950/30"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-[#0f241b] dark:text-white">
                      {ACTION_LABEL[a.action] ?? a.action}
                    </span>
                    <span className="muted shrink-0 tabular-nums">{formatDateTime(a.createdAt)}</span>
                  </div>
                  <div className="muted mt-0.5 truncate">
                    {a.org.name}
                    {a.user?.name ? " · " + a.user.name : ""}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
