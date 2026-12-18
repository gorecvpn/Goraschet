import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canSeeFinance, cashboxScope } from "@/lib/access";
import { todayDate, startOfMonth, endOfMonth, formatDate } from "@/lib/dates";
import { contractState, profitFromPayments, expensesIn, monthlySeries, forecast, investorBalance, monthLabel, availableToWithdrawBreakdown } from "@/lib/stats";
import { Stat, Card, Money, Badge, Empty } from "@/components/ui";
import { BarChart } from "@/components/BarChart";
import { ForecastChart } from "@/components/ForecastChart";
import { WithdrawCard } from "@/components/WithdrawCard";
import { Flash } from "@/components/Flash";
import { formatRub } from "@/lib/money";
import { debtorStatus, riskScore } from "@/lib/debtors";
import { onboardingSteps } from "@/lib/onboarding";
import { totalSupplierDebt } from "@/lib/suppliers";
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
        const [cashboxesN, tariffs, clients, contractsN, staff] = await Promise.all([
          prisma.cashbox.count({ where: { orgId: u.orgId } }), prisma.tariff.count({ where: { orgId: u.orgId } }), prisma.client.count({ where: { orgId: u.orgId } }),
          prisma.contract.count({ where: { orgId: u.orgId } }), prisma.user.count({ where: { orgId: u.orgId, role: { not: "OWNER" } } }),
        ]);
        return { cashboxes: cashboxesN, tariffs, requisites: u.org.requisites.length, clients, contracts: contractsN, staff };
      })())
    : [];
  const stepsDone = steps.filter((s) => s.done).length;
  const risky = [...debtors].sort((a, b) => b.risk - a.risk);
  const series = monthlySeries(contracts, txs, today, 12);
  const fc = forecast(contracts, today, 6);
  const dueToday = states.filter((x) => x.c.schedule.some((i) => i.dueDate.getTime() === today.getTime() && i.paidAmount < i.amount));
  const activeClientsCount = new Set(active.map((c) => c.clientId)).size;
  const collectionRate = expectedMonth ? Math.round((paidOfExpected * 100) / expectedMonth) : 0;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />

      {/* Изумрудный приветственный баннер в стиле Сбера */}
      <div className="sber-banner mb-5 p-5 sm:p-7">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="text-xs font-medium text-emerald-200/80">
              Сегодня {formatDate(today)} · {u.org.name}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              Ассаляму алейкум, {u.name.split(" ")[0]}
            </h1>
            <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-emerald-100/85">
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Активных договоров: {active.length}
              </span>
              <span className="rounded-full bg-white/12 px-3 py-1 font-semibold backdrop-blur">
                Сбор за месяц: {collectionRate}%
              </span>
            </div>
          </div>
          <div className="no-print flex flex-wrap gap-2">
            <Link href="/contracts/new" className="btn rounded-2xl px-5 py-2.5">+ Договор</Link>
            <Link
              href="/payments/new"
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/12 px-5 py-2.5 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Оплата
            </Link>
            <Link
              href="/clients/new"
              className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white/95 backdrop-blur transition hover:bg-white/20 active:scale-[0.97]"
            >
              + Клиент
            </Link>
          </div>
        </div>
      </div>

      {steps.length > 0 && stepsDone < steps.length && (
        <div className="card mb-5">
          <div className="mb-2.5 flex items-center justify-between gap-2">
            <h2 className="font-bold text-[#0d2118] dark:text-white">Запуск: готово {stepsDone} из {steps.length}</h2>
            <form action={hideOnboarding}><button className="muted text-xs hover:underline">скрыть</button></form>
          </div>
          <div className="mb-3.5 h-2 overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
            <div
              className="h-full rounded-full transition-all duration-700"
              style={{
                width: (stepsDone * 100) / steps.length + "%",
                background: "linear-gradient(90deg, #21a038 0%, #19b965 55%, #12b5a6 100%)",
              }}
            />
          </div>
          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {steps.map((s) => (
              <Link
                key={s.key}
                href={s.href}
                className={
                  "flex items-start gap-2.5 rounded-2xl border p-3 text-sm transition " +
                  (s.done
                    ? "border-emerald-200 bg-[#ecfdf3] dark:border-emerald-900 dark:bg-emerald-950/35"
                    : "border-[#0f2d1e]/[0.08] hover:border-emerald-300 hover:bg-[#f5fdf8] dark:border-emerald-400/12 dark:hover:bg-emerald-950/30")
                }
              >
                <span className={"mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold " + (s.done ? "bg-[#19b965] text-white" : "border border-slate-300 dark:border-emerald-700")}>
                  {s.done ? "✓" : ""}
                </span>
                <span>
                  <span className="font-semibold">{s.label}</span>
                  <span className="muted block text-xs">{s.hint}</span>
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {finance && <WithdrawCard breakdown={withdraw} href="/profit" className="mb-5" />}

      <div className="stagger grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {finance ? (
          <Stat accent="mint" label="Прибыль за месяц" value={<Money v={netMonth} />} tone={netMonth >= 0 ? "good" : "bad"} hint={"маржа " + formatRub(month.margin) + " − инвесторы − расходы"} href="/profit" />
        ) : (
          <Stat accent="mint" label="Собрано за месяц" value={<Money v={month.collected} />} tone="good" />
        )}
        <Stat accent="sky" label="В кассах" value={<Money v={cash} />} hint={finance ? withdraw.summaryLine : undefined} href="/cashboxes" />
        <Stat accent="peach" label="Просрочено" value={<Money v={overdue} />} tone={overdue ? "bad" : "default"} hint={debtors.length + " должник(ов)"} href="/debtors" />
        <Stat accent="lavender" label="Портфель (остаток долга)" value={<Money v={portfolio} />} hint={active.length + " активных договоров"} href="/contracts" />
        {finance ? (
          <Stat label="Собрано за месяц" value={<Money v={month.collected} />} tone="good" href="/payments" />
        ) : (
          <Stat label="Активных клиентов" value={activeClientsCount} hint={active.length + " договоров в работе"} href="/clients" />
        )}
        <Stat label="Ожидается в этом месяце" value={<Money v={expectedMonth} />} hint={"по графику оплачено " + collectionRate + "%"} />
        <Stat label="Платежи сегодня" value={dueToday.length} hint="клиентов должны заплатить" href="/debtors?tab=today" />
        <Stat label="Расходы за месяц" value={<Money v={expMonth} />} href="/cashboxes" />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-3">
        <Card title="Поступления и прибыль по месяцам" className="lg:col-span-2">
          <BarChart
            data={series.map((s) => ({ label: monthLabel(s.key), values: finance ? [s.collected, s.net] : [s.collected] }))}
            series={finance ? [{ name: "Собрано", color: "#19b965" }, { name: "Прибыль", color: "#6366f1" }] : [{ name: "Собрано", color: "#19b965" }]}
          />
        </Card>
        <Card title="Прогноз поступлений на 6 месяцев">
          <ForecastChart items={fc.map((f) => ({ key: f.key, label: monthLabel(f.key), expected: f.expected }))} />
        </Card>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Card title="С кого начинать" actions={<Link href="/debtors?tab=call" className="link text-sm">Связаться сегодня →</Link>}>
          {debtors.length === 0 ? <Empty>Просрочек нет — все платят по графику</Empty> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {risky.slice(0, 5).map(({ c, s, ds }) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <Link href={"/clients/" + c.clientId} className="block truncate font-semibold hover:text-[#158f48]">
                      {c.client.fullName}
                    </Link>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs">
                      <Link href={"/contracts/" + c.id} className="muted hover:text-[#158f48]">
                        {u.org.contractPrefix}{c.number} · {c.productName}
                      </Link>
                      {ds.broken ? (
                        <Badge tone="red">Нарушил обещание</Badge>
                      ) : ds.promised && ds.promise?.promiseDate ? (
                        <Badge tone="amber">Обещал {formatDate(ds.promise.promiseDate)}</Badge>
                      ) : c.contacts.length === 0 ? (
                        <Badge tone="slate">Без контакта</Badge>
                      ) : ds.contactToday ? (
                        <Badge tone="amber">Связаться сегодня</Badge>
                      ) : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money v={s.overdueAmount} className="font-bold text-rose-600 dark:text-rose-400" />
                    <div className="mt-0.5"><Badge tone={s.overdueDays > 30 ? "red" : "amber"}>{s.overdueDays} дн.</Badge></div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Платят сегодня" actions={<Link href="/debtors?tab=today" className="link text-sm">Все →</Link>}>
          {dueToday.length === 0 ? <Empty>Сегодня платежей по графику нет</Empty> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {dueToday.slice(0, 8).map(({ c }) => {
                const it = c.schedule.find((i) => i.dueDate.getTime() === today.getTime())!;
                return (
                  <li key={c.id} className="flex items-center justify-between py-2.5 text-sm">
                    <Link href={"/contracts/" + c.id} className="font-semibold hover:text-[#158f48]">{c.client.fullName}</Link>
                    <Money v={it.amount - it.paidAmount} className="font-semibold" />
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
