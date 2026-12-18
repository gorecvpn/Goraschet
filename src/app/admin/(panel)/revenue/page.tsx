import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { BarChart } from "@/components/BarChart";
import { SubmitButton } from "@/components/SubmitButton";
import { daysLeft, effectiveStatus, STATUS_LABEL } from "@/lib/subscription";
import { getPlanMap } from "@/lib/billing";
import { getPlan } from "@/lib/plans";
import { formatDate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import { BILLING_MODEL_LABEL, PLATFORM_FEE_STATUS_LABEL, SALES_FEE_BASE_LABEL } from "@/lib/p2p";
import { adminUpdateFeeStatus } from "../../actions";
import type { PlatformFeeStatus } from "@prisma/client";

export const metadata = { title: "Доходы и комиссии" };

const MONTH_SHORT = ["Янв", "Фев", "Мар", "Апр", "Май", "Июн", "Июл", "Авг", "Сен", "Окт", "Ноя", "Дек"];
function monthKey(d: Date) {
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
}

export default async function AdminRevenuePage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; orgId?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "revenue.read")) {
    return <AdminForbidden role={admin.role} section="Доходы и комиссии" />;
  }

  const rawStatus = (sp.status ?? "all").toUpperCase();
  const statusFilter: "all" | PlatformFeeStatus =
    rawStatus === "PENDING" || rawStatus === "UNPAID"
      ? "UNPAID"
      : rawStatus === "PAID" || rawStatus === "WAIVED"
        ? (rawStatus as PlatformFeeStatus)
        : "all";
  const orgIdFilter = (sp.orgId ?? "").trim();

  const now = new Date();
  const months: { key: string; label: string; start: Date }[] = [];
  for (let i = 5; i >= 0; i--) {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    months.push({
      key: monthKey(start),
      label: MONTH_SHORT[start.getUTCMonth()] + " " + String(start.getUTCFullYear()).slice(-2),
      start,
    });
  }
  const since6m = months[0].start;

  const [planMap, orgs, feeSummary, fees, contracts6m, deals6m, fees6m] = await Promise.all([
    getPlanMap(),
    prisma.organization.findMany({
      select: {
        id: true,
        name: true,
        plan: true,
        subscriptionStatus: true,
        trialEndsAt: true,
        paidUntil: true,
        billingModel: true,
        salesFeeBps: true,
      },
      orderBy: { name: "asc" },
    }),
    prisma.platformFeeAccrual.groupBy({
      by: ["status"],
      _count: { id: true },
      _sum: { feeAmount: true, baseAmount: true },
    }),
    prisma.platformFeeAccrual.findMany({
      where: {
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(orgIdFilter ? { orgId: orgIdFilter } : {}),
      },
      include: {
        org: { select: { id: true, name: true } },
        deal: { select: { code: true, itemName: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 250,
    }),
    prisma.contract.findMany({
      where: { createdAt: { gte: since6m }, status: { not: "CANCELLED" } },
      select: { createdAt: true, total: true },
    }),
    prisma.p2pDeal.findMany({
      where: { createdAt: { gte: since6m }, status: "COMPLETED" },
      select: { createdAt: true, itemPrice: true },
    }),
    prisma.platformFeeAccrual.findMany({
      where: { createdAt: { gte: since6m } },
      select: { createdAt: true, feeAmount: true, status: true },
    }),
  ]);

  const paidSum = feeSummary.find((x) => x.status === "PAID")?._sum.feeAmount ?? 0;
  const unpaidSum = feeSummary.find((x) => x.status === "UNPAID")?._sum.feeAmount ?? 0;
  const waivedSum = feeSummary.find((x) => x.status === "WAIVED")?._sum.feeAmount ?? 0;
  const totalAccrued = paidSum + unpaidSum + waivedSum;

  const resolvePlan = (code: string) => {
    const key = (code || "business").trim().toLowerCase();
    const dbPlan = planMap.get(key === "start" ? "standard" : key) ?? planMap.get(key);
    if (dbPlan) return { name: dbPlan.name, priceRub: dbPlan.priceMonthlyRub };
    const fb = getPlan(code);
    return { name: fb.name, priceRub: fb.priceRub };
  };

  const orgWithSt = orgs.map((o) => ({ o, st: effectiveStatus(o, now), left: daysLeft(o, now) }));
  const activePaidSubs = orgWithSt.filter((x) => x.st === "ACTIVE" && x.o.billingModel !== "SALES_PERCENT");
  const mrrKopecks = activePaidSubs.reduce((sum, x) => sum + resolvePlan(x.o.plan).priceRub * 100, 0);

  const monthlyRows = months.map((m) => {
    const contractsVol = contracts6m.filter((c) => monthKey(c.createdAt) === m.key).reduce((a, b) => a + b.total, 0);
    const buyoutVol = deals6m.filter((d) => monthKey(d.createdAt) === m.key).reduce((a, b) => a + b.itemPrice, 0);
    const accrued = fees6m.filter((f) => monthKey(f.createdAt) === m.key).reduce((a, b) => a + b.feeAmount, 0);
    const paid = fees6m
      .filter((f) => monthKey(f.createdAt) === m.key && f.status === "PAID")
      .reduce((a, b) => a + b.feeAmount, 0);
    return { ...m, contractsVol, buyoutVol, accrued, paid };
  });

  const returnTo =
    "/admin/revenue?" +
    new URLSearchParams({
      ...(statusFilter !== "all" ? { status: statusFilter } : {}),
      ...(orgIdFilter ? { orgId: orgIdFilter } : {}),
    }).toString();

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Доходы и комиссии"
        subtitle="Подписки компаний, начисления комиссий с продаж и динамика за последние 6 месяцев"
        actions={
          <a href="/api/admin/export/fees" className="btn-sec btn-sm">
            Скачать CSV комиссий
          </a>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Оценка MRR (подписки)"
          value={formatRub(mrrKopecks)}
          hint={activePaidSubs.length + " активных подписок"}
          tone="good"
          accent="mint"
        />
        <Stat label="Начислено комиссий" value={formatRub(totalAccrued)} accent="sky" />
        <Stat label="Оплачено комиссий" value={formatRub(paidSum)} tone="good" accent="lavender" />
        <Stat
          label="К оплате"
          value={formatRub(unpaidSum)}
          tone={unpaidSum > 0 ? "warn" : "default"}
          accent="peach"
        />
        <Stat label="Списано" value={formatRub(waivedSum)} />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <Card title="Комиссии по месяцам (6 мес.)">
          <BarChart
            data={monthlyRows.map((r) => ({ label: r.label, values: [r.accrued, r.paid] }))}
            series={[
              { name: "Начислено", color: "#19b965" },
              { name: "Оплачено", color: "#3b82f6" },
            ]}
          />
        </Card>
        <Card title="Помесячная сводка">
          <Table>
            <thead>
              <tr>
                <th>Месяц</th>
                <th>Договоры</th>
                <th>Выкуп Мурабаха</th>
                <th>Начислено</th>
                <th>Оплачено</th>
              </tr>
            </thead>
            <tbody>
              {monthlyRows.map((r) => (
                <tr key={r.key}>
                  <td className="font-medium">{r.label}</td>
                  <td><Money v={r.contractsVol} /></td>
                  <td><Money v={r.buyoutVol} /></td>
                  <td><Money v={r.accrued} className="font-semibold" /></td>
                  <td><Money v={r.paid} className="text-[#148f47] dark:text-emerald-400" /></td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
      </div>

      {/* Filterable Fees Table */}
      <Card
        title={"Начисления комиссий (" + fees.length + ")"}
        actions={
          <form className="flex flex-wrap items-center gap-2">
            <select name="status" defaultValue={statusFilter} className="input py-1.5 text-xs">
              <option value="all">Все статусы</option>
              <option value="UNPAID">К оплате</option>
              <option value="PAID">Оплачено</option>
              <option value="WAIVED">Списано</option>
            </select>
            <select name="orgId" defaultValue={orgIdFilter} className="input py-1.5 text-xs">
              <option value="">Все компании</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
            <button className="btn-sec btn-sm">Показать</button>
          </form>
        }
      >
        {fees.length === 0 ? (
          <Empty>Начислений комиссий по выбранному фильтру нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Компания</th>
                <th>Сделка Мурабаха</th>
                <th>База и ставка</th>
                <th>Комиссия</th>
                <th>Статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {fees.map((f) => (
                <tr key={f.id}>
                  <td className="text-xs">{formatDate(f.createdAt)}</td>
                  <td>
                    <Link href={"/admin/companies/" + f.org.id} className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                      {f.org.name}
                    </Link>
                  </td>
                  <td className="text-xs">
                    {f.deal ? (
                      <>
                        <span className="font-mono font-semibold">{f.deal.code}</span> · {f.deal.itemName}
                      </>
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="text-xs">
                    <Money v={f.baseAmount} /> · {formatBp(f.feeBps)}
                    <div className="muted text-[11px]">{SALES_FEE_BASE_LABEL[f.feeBase]}</div>
                  </td>
                  <td>
                    <Money v={f.feeAmount} className="font-semibold" />
                  </td>
                  <td>
                    <Badge tone={f.status === "PAID" ? "green" : f.status === "WAIVED" ? "slate" : "amber"}>
                      {PLATFORM_FEE_STATUS_LABEL[f.status]}
                    </Badge>
                    {f.paidAt && <div className="muted mt-0.5 text-[11px]">{formatDate(f.paidAt)}</div>}
                  </td>
                  <td className="text-right">
                    {f.status === "UNPAID" && (
                      <div className="flex justify-end gap-1.5">
                        <form action={adminUpdateFeeStatus.bind(null, f.id, "PAID", returnTo)}>
                          <SubmitButton className="btn btn-sm">Оплачено</SubmitButton>
                        </form>
                        <form action={adminUpdateFeeStatus.bind(null, f.id, "WAIVED", returnTo)}>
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

      {/* Subscriptions Overview */}
      <Card title="Подписки и модели биллинга компаний">
        <Table>
          <thead>
            <tr>
              <th>Компания</th>
              <th>Тариф</th>
              <th>Стоимость</th>
              <th>Модель биллинга</th>
              <th>Статус</th>
              <th>Срок</th>
            </tr>
          </thead>
          <tbody>
            {orgWithSt.map(({ o, st, left }) => {
              const pl = resolvePlan(o.plan);
              return (
                <tr key={o.id}>
                  <td>
                    <Link href={"/admin/companies/" + o.id} className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                      {o.name}
                    </Link>
                  </td>
                  <td><Badge tone="slate">{pl.name}</Badge></td>
                  <td className="text-xs tabular-nums">
                    {o.billingModel === "SALES_PERCENT" ? "—" : pl.priceRub.toLocaleString("ru-RU") + " ₽/мес"}
                  </td>
                  <td className="text-xs">
                    {BILLING_MODEL_LABEL[o.billingModel]}
                    {o.billingModel !== "SUBSCRIPTION" ? " (" + formatBp(o.salesFeeBps) + ")" : ""}
                  </td>
                  <td>
                    <Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "blue" : "red"}>
                      {STATUS_LABEL[st]}
                    </Badge>
                  </td>
                  <td className="text-xs">
                    {st === "ACTIVE" && o.paidUntil
                      ? "до " + formatDate(o.paidUntil) + (left !== null ? " (" + left + " дн.)" : "")
                      : st === "TRIAL"
                        ? "триал до " + formatDate(o.trialEndsAt) + (left !== null ? " (" + left + " дн.)" : "")
                        : "—"}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
