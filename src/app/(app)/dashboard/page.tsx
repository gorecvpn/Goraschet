import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canSeeFinance, cashboxScope } from "@/lib/access";
import { todayDate, startOfMonth, endOfMonth, formatDate } from "@/lib/dates";
import { contractState, profitFromPayments, expensesIn, monthlySeries, forecast, investorBalance, monthLabel } from "@/lib/stats";
import { PageHeader, Stat, Card, Money, Badge, Empty } from "@/components/ui";
import { BarChart } from "@/components/BarChart";
import { Flash } from "@/components/Flash";
import { formatRub } from "@/lib/money";

export const metadata = { title: "Главная" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const mFrom = startOfMonth(today), mTo = endOfMonth(today);
  const finance = canSeeFinance(u);
  const [contracts, txs, investors, cashboxes] = await Promise.all([
    prisma.contract.findMany({ where: { ...contractScope(u), status: { not: "CANCELLED" } }, include: { schedule: true, payments: true, investor: true, client: true } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId }, select: { type: true, amount: true, date: true, investorId: true, cashboxId: true } }),
    finance ? prisma.investor.findMany({ where: { orgId: u.orgId } }) : Promise.resolve([]),
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
  ]);
  const active = contracts.filter((c) => c.status === "ACTIVE");
  const states = active.map((c) => ({ c, s: contractState(c, today) }));
  const portfolio = states.reduce((a, x) => a + x.s.remaining, 0);
  const overdue = states.reduce((a, x) => a + x.s.overdueAmount, 0);
  const debtors = states.filter((x) => x.s.overdueAmount > 0).sort((a, b) => b.s.overdueDays - a.s.overdueDays);
  let expectedMonth = 0, paidOfExpected = 0;
  for (const c of contracts) for (const it of c.schedule) if (it.dueDate >= mFrom && it.dueDate <= mTo) { expectedMonth += it.amount; paidOfExpected += it.paidAmount; }
  const month = profitFromPayments(contracts, mFrom, mTo);
  const expMonth = expensesIn(txs, mFrom, mTo);
  const netMonth = month.margin - month.investorShare - expMonth;
  const boxIds = new Set(cashboxes.map((b) => b.id));
  const cash = txs.filter((t) => boxIds.has(t.cashboxId)).reduce((s, t) => s + t.amount, 0);
  const owedInvestors = investors.reduce((s, i) => s + Math.max(0, investorBalance(i, contracts, txs).balance), 0);
  const canTake = Math.max(0, cash - owedInvestors);
  const series = monthlySeries(contracts, txs, today, 12);
  const fc = forecast(contracts, today, 6);
  const dueToday = states.filter((x) => x.c.schedule.some((it) => it.dueDate.getTime() === today.getTime() && it.paidAmount < it.amount));
  const collectionRate = expectedMonth ? Math.round((paidOfExpected * 100) / expectedMonth) : 0;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title={"Ассаляму алейкум, " + u.name.split(" ")[0]}
        subtitle={"Сегодня " + formatDate(today) + " · " + u.org.name}
        actions={<><Link href="/contracts/new" className="btn">+ Договор</Link><Link href="/payments/new" className="btn-sec">Принять оплату</Link></>}
      />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        {finance ? (
          <Stat label="Прибыль за месяц" value={<Money v={netMonth} />} tone={netMonth >= 0 ? "good" : "bad"} hint={"маржа " + formatRub(month.margin) + " − инвесторы − расходы"} href="/profit" />
        ) : (
          <Stat label="Собрано за месяц" value={<Money v={month.collected} />} tone="good" />
        )}
        {finance ? <Stat label="Можно забрать" value={<Money v={canTake} />} hint="в кассах за вычетом долга инвесторам" href="/cashboxes" /> : <Stat label="В кассах" value={<Money v={cash} />} href="/cashboxes" />}
        <Stat label="Просрочено" value={<Money v={overdue} />} tone={overdue ? "bad" : "default"} hint={debtors.length + " должник(ов)"} href="/debtors" />
        <Stat label="Портфель (остаток долга)" value={<Money v={portfolio} />} hint={active.length + " активных договоров"} href="/contracts" />
        <Stat label="Собрано за месяц" value={<Money v={month.collected} />} tone="good" href="/payments" />
        <Stat label="Ожидается в этом месяце" value={<Money v={expectedMonth} />} hint={"по графику оплачено " + collectionRate + "%"} />
        <Stat label="Платежи сегодня" value={dueToday.length} hint="клиентов должны заплатить" href="/debtors?tab=today" />
        <Stat label="Расходы за месяц" value={<Money v={expMonth} />} href="/cashboxes" />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Поступления и прибыль по месяцам" className="lg:col-span-2">
          <BarChart
            data={series.map((s) => ({ label: monthLabel(s.key), values: finance ? [s.collected, s.net] : [s.collected] }))}
            series={finance ? [{ name: "Собрано", color: "#14b8a6" }, { name: "Прибыль", color: "#6366f1" }] : [{ name: "Собрано", color: "#14b8a6" }]}
          />
        </Card>
        <Card title="Прогноз поступлений">
          <ul className="space-y-2">
            {fc.map((f) => (
              <li key={f.key} className="flex items-center justify-between text-sm">
                <span className="muted">{monthLabel(f.key)}</span>
                <Money v={f.expected} className="font-medium" />
              </li>
            ))}
          </ul>
          <p className="muted mt-3 text-xs">По неоплаченным платежам графика; просроченное включено в текущий месяц.</p>
        </Card>
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Самые долгие просрочки" actions={<Link href="/debtors" className="link text-sm">Все должники →</Link>}>
          {debtors.length === 0 ? <Empty>Просрочек нет — альхамдулиллях</Empty> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {debtors.slice(0, 6).map(({ c, s }) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <Link href={"/contracts/" + c.id} className="min-w-0">
                    <div className="truncate font-medium">{c.client.fullName}</div>
                    <div className="muted truncate text-xs">{u.org.contractPrefix}{c.number} · {c.productName}</div>
                  </Link>
                  <div className="text-right">
                    <Money v={s.overdueAmount} className="font-semibold text-rose-600 dark:text-rose-400" />
                    <div><Badge tone="red">{s.overdueDays} дн.</Badge></div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Платят сегодня">
          {dueToday.length === 0 ? <Empty>Сегодня платежей по графику нет</Empty> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {dueToday.slice(0, 8).map(({ c }) => {
                const it = c.schedule.find((i) => i.dueDate.getTime() === today.getTime())!;
                return (
                  <li key={c.id} className="flex items-center justify-between py-2 text-sm">
                    <Link href={"/contracts/" + c.id} className="font-medium">{c.client.fullName}</Link>
                    <Money v={it.amount - it.paidAmount} />
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
