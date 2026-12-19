import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Stat } from "@/components/ui";
import { BarChart } from "@/components/BarChart";
import { WithdrawCard } from "@/components/WithdrawCard";
import { todayDate, startOfMonth, endOfMonth, parseDate, toISODate } from "@/lib/dates";
import { profitFromPayments, expensesIn, monthlySeries, investorBalance, monthLabel, availableToWithdrawBreakdown } from "@/lib/stats";
import { totalSupplierDebt } from "@/lib/suppliers";
import { formatRub } from "@/lib/money";

export const metadata = { title: "Прибыль" };

export default async function ProfitPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const today = todayDate();
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : toISODate(today).slice(0, 7);
  const from = parseDate(month + "-01"), to = endOfMonth(from);
  const [contracts, txs, investors, boxes] = await Promise.all([
    prisma.contract.findMany({ where: { orgId: u.orgId, status: { not: "CANCELLED" } }, include: { schedule: true, payments: true, investor: true, fundings: true } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId }, select: { type: true, amount: true, date: true, investorId: true, category: true, cashboxId: true } }),
    prisma.investor.findMany({ where: { orgId: u.orgId } }),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } }),
  ]);
  const p = profitFromPayments(contracts, from, to);
  const exp = expensesIn(txs, from, to);
  const net = p.margin - p.investorShare - exp;
  const byCat = new Map<string, number>();
  for (const t of txs) if (t.type === "EXPENSE" && t.date >= from && t.date <= to) byCat.set(t.category ?? "Без категории", (byCat.get(t.category ?? "Без категории") ?? 0) - t.amount);
  const boxIds = new Set(boxes.map((b) => b.id));
  const cash = txs.filter((t) => boxIds.has(t.cashboxId)).reduce((s, t) => s + t.amount, 0);
  const invSum = investors.map((i) => investorBalance(i, contracts, txs));
  const owed = invSum.reduce((s, b) => s + Math.max(0, b.balance), 0);
  // в кассах лежит только свободная часть денег инвесторов; то, что в договорах, ещё у клиентов
  const owedCash = invSum.reduce((s, b) => s + Math.max(0, b.free), 0);
  const supplierDebt = await totalSupplierDebt(u.orgId);
  const withdraw = availableToWithdrawBreakdown({ cashboxesTotal: cash, supplierDebt, investorPayoutsDue: owedCash });
  const withdrawnMonth = txs.filter((t) => t.type === "WITHDRAWAL" && t.date >= from && t.date <= to).reduce((s, t) => s - t.amount, 0);
  const series = monthlySeries(contracts, txs, startOfMonth(today) > from ? to : today, 12);
  return (
    <div>
      <PageHeader title="Прибыль" subtitle="Маржа из полученных оплат минус доля инвесторов и расходы" actions={<form className="flex gap-2"><input type="month" name="month" defaultValue={month} className="input" /><button className="btn-sec">Показать</button></form>} />
      <WithdrawCard breakdown={withdraw} className="mb-4" />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={"Чистая прибыль за " + monthLabel(month)} value={<Money v={net} />} tone={net >= 0 ? "good" : "bad"} />
        <Stat label="Маржа из оплат" value={<Money v={p.margin} />} hint={"из собранных " + formatRub(p.collected)} />
        <Stat label="Доля инвесторов" value={<Money v={p.investorShare} />} />
        <Stat label="Расходы" value={<Money v={exp} />} tone={exp ? "warn" : "default"} />
        <Stat label="В кассах" value={<Money v={cash} />} href="/cashboxes" />
        <Stat label="Капитал инвесторов" value={<Money v={owed} />} hint={"из них в кассах " + formatRub(owedCash)} href="/investors" />
        {supplierDebt > 0 && <Stat label="Долг поставщикам" value={<Money v={supplierDebt} />} tone="warn" href="/suppliers" />}
        <Stat label="Изъято за месяц" value={<Money v={withdrawnMonth} />} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Прибыль по месяцам" className="lg:col-span-2">
          <BarChart data={series.map((s) => ({ label: monthLabel(s.key), values: [s.margin, s.net] }))} series={[{ name: "Маржа", color: "#14b8a6" }, { name: "Чистая прибыль", color: "#6366f1" }]} />
        </Card>
        <Card title="Расходы по категориям">
          {byCat.size === 0 ? <p className="muted text-sm">Расходов нет</p> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
              {[...byCat.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => (
                <li key={k} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span className="min-w-0 truncate">{k}</span>
                  <Money v={v} className="shrink-0 font-semibold" />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <p className="muted mt-4 text-xs">Маржа считается пропорционально каждой поступившей оплате: доля (сумма договора − закупка) в сумме договора. Если закупка не указана — используется наценка.</p>
    </div>
  );
}
