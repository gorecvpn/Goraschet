import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Stat } from "@/components/ui";
import { todayDate, startOfMonth, parseDate, toISODate, formatDate } from "@/lib/dates";
import { contractState, profitFromPayments } from "@/lib/stats";
import { CASH_TX_LABEL } from "@/lib/cash";

export const metadata = { title: "Отчёты" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const today = todayDate();
  const safe = (s: string | undefined, d: Date) => { try { return s ? parseDate(s) : d; } catch { return d; } };
  const from = safe(sp.from, startOfMonth(today)), to = safe(sp.to, today);
  const [contracts, users, txs] = await Promise.all([
    prisma.contract.findMany({ where: { orgId: u.orgId }, include: { schedule: true, payments: true, investor: true } }),
    prisma.user.findMany({ where: { orgId: u.orgId } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId, date: { gte: from, lte: to } } }),
  ]);
  const live = contracts.filter((c) => c.status !== "CANCELLED");
  const issued = live.filter((c) => c.startDate >= from && c.startDate <= to);
  const p = profitFromPayments(live, from, to);
  let dueInPeriod = 0, paidOfDue = 0;
  for (const c of live) for (const it of c.schedule) if (it.dueDate >= from && it.dueDate <= to) { dueInPeriod += it.amount; paidOfDue += it.paidAmount; }
  const byManager = users.map((x) => {
    const mine = live.filter((c) => c.managerId === x.id);
    const st = mine.filter((c) => c.status === "ACTIVE").map((c) => contractState(c, today));
    return {
      name: x.name,
      issued: mine.filter((c) => c.startDate >= from && c.startDate <= to).length,
      issuedSum: mine.filter((c) => c.startDate >= from && c.startDate <= to).reduce((s, c) => s + c.total, 0),
      collected: profitFromPayments(mine, from, to).collected,
      portfolio: st.reduce((s, q) => s + q.remaining, 0),
      overdue: st.reduce((s, q) => s + q.overdueAmount, 0),
    };
  }).filter((r) => r.issued || r.portfolio || r.collected);
  const flow = new Map<string, number>();
  for (const t of txs) flow.set(t.type, (flow.get(t.type) ?? 0) + t.amount);
  const q = "from=" + toISODate(from) + "&to=" + toISODate(to);
  return (
    <div>
      <PageHeader title="Отчёты" subtitle={formatDate(from) + " — " + formatDate(to)} actions={
        <form className="flex flex-wrap gap-2"><input type="date" name="from" defaultValue={toISODate(from)} className="input w-auto" /><input type="date" name="to" defaultValue={toISODate(to)} className="input w-auto" /><button className="btn-sec">Показать</button></form>
      } />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Оформлено договоров" value={issued.length} hint={<Money v={issued.reduce((s, c) => s + c.total, 0)} />} />
        <Stat label="Выдано товара (цена)" value={<Money v={issued.reduce((s, c) => s + c.price, 0)} />} />
        <Stat label="Собрано" value={<Money v={p.collected} />} tone="good" />
        <Stat label="Собираемость по графику" value={(dueInPeriod ? Math.round((paidOfDue * 100) / dueInPeriod) : 0) + "%"} hint={<><Money v={paidOfDue} /> из <Money v={dueInPeriod} /></>} />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="По менеджерам">
          <Table>
            <thead><tr><th>Менеджер</th><th>Договоров</th><th>Собрано</th><th>Портфель</th><th>Просрочка</th></tr></thead>
            <tbody>{byManager.map((r) => <tr key={r.name}><td>{r.name}</td><td>{r.issued} · <Money v={r.issuedSum} /></td><td><Money v={r.collected} /></td><td><Money v={r.portfolio} /></td><td><Money v={r.overdue} className={r.overdue ? "text-rose-600" : ""} /></td></tr>)}</tbody>
          </Table>
        </Card>
        <Card title="Движение денег (ДДС)">
          <Table><tbody>{[...flow.entries()].map(([k, v]) => <tr key={k}><td>{CASH_TX_LABEL[k as keyof typeof CASH_TX_LABEL]}</td><td className="text-right"><Money v={v} className={v < 0 ? "text-rose-600" : "text-emerald-600"} /></td></tr>)}
            <tr><td className="font-semibold">Итого</td><td className="text-right font-semibold"><Money v={[...flow.values()].reduce((a, b) => a + b, 0)} /></td></tr></tbody></Table>
        </Card>
      </div>
      <Card title="Выгрузка отчётов в Excel" className="mt-4">
        <div className="flex flex-wrap gap-2">
          {[["contracts", "Договоры"], ["payments", "Оплаты"], ["schedule", "Графики"], ["debtors", "Должники"], ["cash", "Кассовые операции"], ["clients", "Клиенты"]].map(([k, l]) => <a key={k} href={"/api/export/" + k + "?format=xlsx&" + q} className="btn-sec btn-sm">{l}</a>)}
        </div>
      </Card>
    </div>
  );
}
