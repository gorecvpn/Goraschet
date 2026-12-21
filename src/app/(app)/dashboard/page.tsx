import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canSeeFinance, cashboxScope } from "@/lib/access";
import { todayDate, startOfMonth, endOfMonth, formatDate } from "@/lib/dates";
import { contractState, profitFromPayments, expensesIn, monthlySeries, forecast, investorBalance, monthLabel, availableToWithdrawBreakdown } from "@/lib/stats";
import { debtorStatus, riskScore } from "@/lib/debtors";
import { onboardingSteps } from "@/lib/onboarding";
import { totalSupplierDebt } from "@/lib/suppliers";
import { DashboardView, type DashboardRiskyDebtor } from "@/components/views/DashboardView";
import { hideOnboarding } from "./actions";

export const metadata = { title: "Главная" };

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const mFrom = startOfMonth(today), mTo = endOfMonth(today);
  const finance = canSeeFinance(u);
  const [contracts, txs, investors, cashboxes] = await Promise.all([
    prisma.contract.findMany({
      where: { ...contractScope(u), status: { not: "CANCELLED" } },
      include: {
        schedule: true,
        payments: true,
        investor: true,
        fundings: true,
        client: true,
        contacts: { orderBy: { createdAt: "desc" }, take: 10 },
      },
    }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId }, select: { type: true, amount: true, date: true, investorId: true, cashboxId: true } }),
    finance ? prisma.investor.findMany({ where: { orgId: u.orgId } }) : Promise.resolve([]),
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
  ]);
  const active = contracts.filter((c) => c.status === "ACTIVE");
  const states = active.map((c) => ({ c, s: contractState(c, today) }));
  const portfolio = states.reduce((a, x) => a + x.s.remaining, 0);
  const overdue = states.reduce((a, x) => a + x.s.overdueAmount, 0);
  const debtors = states
    .filter((x) => x.s.overdueAmount > 0)
    .map((x) => ({
      ...x,
      ds: debtorStatus({ overdueAmount: x.s.overdueAmount, contacts: x.c.contacts, payments: x.c.payments, today }),
      risk: riskScore(x.s.overdueAmount, x.s.overdueDays),
    }))
    .sort((a, b) => b.s.overdueDays - a.s.overdueDays);
  let expectedMonth = 0, paidOfExpected = 0;
  for (const c of contracts) for (const it of c.schedule) if (it.dueDate >= mFrom && it.dueDate <= mTo) { expectedMonth += it.amount; paidOfExpected += it.paidAmount; }
  const month = profitFromPayments(contracts, mFrom, mTo);
  const expMonth = expensesIn(txs, mFrom, mTo);
  const netMonth = month.margin - month.investorShare - expMonth;
  const boxIds = new Set(cashboxes.map((b) => b.id));
  const cash = txs.filter((t) => boxIds.has(t.cashboxId)).reduce((s, t) => s + t.amount, 0);
  // свободные деньги инвесторов лежат в кассах; вложенные в договоры — ещё у клиентов
  const owedInvestors = investors.reduce((s, i) => s + Math.max(0, investorBalance(i, contracts, txs).free), 0);
  const supplierDebt = finance ? await totalSupplierDebt(u.orgId) : 0;
  const withdraw = availableToWithdrawBreakdown({ cashboxesTotal: cash, supplierDebt, investorPayoutsDue: owedInvestors });
  const steps = u.role === "OWNER" && !u.org.onboardingHidden
    ? onboardingSteps(await (async () => {
        const [cashboxesN, tariffs, clients, contractsN] = await Promise.all([
          prisma.cashbox.count({ where: { orgId: u.orgId } }), prisma.tariff.count({ where: { orgId: u.orgId } }), prisma.client.count({ where: { orgId: u.orgId } }),
          prisma.contract.count({ where: { orgId: u.orgId } }),
        ]);
        return { cashboxes: cashboxesN, tariffs, clients, contracts: contractsN };
      })())
    : [];
  const risky = [...debtors].sort((a, b) => b.risk - a.risk);
  const series = monthlySeries(contracts, txs, today, 12);
  const fc = forecast(contracts, today, 6);
  const dueToday = states.filter((x) => x.c.schedule.some((i) => i.dueDate.getTime() === today.getTime() && i.paidAmount < i.amount));
  const activeClientsCount = new Set(active.map((c) => c.clientId)).size;
  const collectionRate = expectedMonth ? Math.round((paidOfExpected * 100) / expectedMonth) : 0;

  const riskyDebtors: DashboardRiskyDebtor[] = risky.slice(0, 5).map(({ c, s, ds }) => ({
    contractId: c.id,
    clientId: c.clientId,
    clientName: c.client.fullName,
    contractNumberLabel: u.org.contractPrefix + c.number,
    productName: c.productName,
    overdueAmount: s.overdueAmount,
    overdueDays: s.overdueDays,
    badge: ds.broken
      ? { tone: "red", text: "Нарушил обещание" }
      : ds.promised && ds.promise?.promiseDate
        ? { tone: "amber", text: "Обещал " + formatDate(ds.promise.promiseDate) }
        : c.contacts.length === 0
          ? { tone: "slate", text: "Без контакта" }
          : ds.contactToday
            ? { tone: "amber", text: "Связаться сегодня" }
            : null,
  }));

  const dueTodayItems = dueToday.slice(0, 8).map(({ c }) => {
    const it = c.schedule.find((i) => i.dueDate.getTime() === today.getTime())!;
    return {
      contractId: c.id,
      clientName: c.client.fullName,
      dueAmount: it.amount - it.paidAmount,
    };
  });

  return (
    <DashboardView
      flashOk={sp.ok}
      flashErr={sp.err}
      todayLabel={formatDate(today)}
      orgName={u.org.name}
      firstName={u.name.split(" ")[0]}
      activeCount={active.length}
      collectionRate={collectionRate}
      finance={finance}
      withdraw={withdraw}
      netMonth={netMonth}
      monthMargin={month.margin}
      monthCollected={month.collected}
      cash={cash}
      overdue={overdue}
      debtorsCount={debtors.length}
      portfolio={portfolio}
      activeClientsCount={activeClientsCount}
      expectedMonth={expectedMonth}
      dueTodayCount={dueToday.length}
      expMonth={expMonth}
      series={series.map((s) => ({ label: monthLabel(s.key), collected: s.collected, net: s.net }))}
      forecast={fc.map((f) => ({ key: f.key, label: monthLabel(f.key), expected: f.expected }))}
      riskyDebtors={riskyDebtors}
      dueTodayItems={dueTodayItems}
      onboardingSteps={steps}
      hideOnboardingAction={hideOnboarding}
    />
  );
}
