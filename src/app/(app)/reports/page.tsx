import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Stat } from "@/components/ui";
import { todayDate, startOfMonth, parseDate, toISODate, formatDate } from "@/lib/dates";
import { contractState, profitFromPayments } from "@/lib/stats";
import { CASH_TX_LABEL } from "@/lib/cash";
import Link from "next/link";
import { agingBuckets, salesByMonth, clientReliability, newVsRepeat, GRADE_LABEL } from "@/lib/reports";
import { monthLabel } from "@/lib/stats";
import { suppliersWithDebt } from "@/lib/suppliers";
import { loadInvestorBooks } from "@/lib/funding";
import { summarizeInvestor } from "@/lib/investors";
import { formatBp } from "@/lib/money";

export const metadata = { title: "Отчёты" };

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const today = todayDate();
  const safe = (s: string | undefined, d: Date) => { try { return s ? parseDate(s) : d; } catch { return d; } };
  const from = safe(sp.from, startOfMonth(today)), to = safe(sp.to, today);
  const [contracts, users, txs, sup, books, clients] = await Promise.all([
    prisma.contract.findMany({ where: { orgId: u.orgId }, include: { schedule: true, payments: true, investor: true, fundings: true } }),
    prisma.user.findMany({ where: { orgId: u.orgId } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId, date: { gte: from, lte: to } } }),
    suppliersWithDebt(u.orgId),
    loadInvestorBooks(u.orgId),
    prisma.client.findMany({ where: { orgId: u.orgId }, select: { id: true, fullName: true } }),
  ]);
  const activeStates = contracts.filter((c) => c.status === "ACTIVE").map((c) => contractState(c, today));
  const aging = agingBuckets(activeStates);
  const sales = salesByMonth(contracts, to, 6);
  const rel = [...clientReliability(contracts, today).values()];
  const names = new Map(clients.map((c) => [c.id, c.fullName]));
  const nvr = newVsRepeat(contracts, from, to);
  const grades = (["good", "mid", "risk", "new"] as const).map((g) => ({ g, n: rel.filter((r) => r.grade === g).length }));
  const risky = rel.filter((r) => r.grade === "risk").sort((a, b) => b.unpaid - a.unpaid || (a.scorePct ?? 0) - (b.scorePct ?? 0)).slice(0, 8);
  const inv = books.investors.filter((i) => !i.archived).map((i) => ({ i, s: summarizeInvestor(i, books.contracts, books.txs) }));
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
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Продажи по месяцам">
          <Table>
            <thead><tr><th>Месяц</th><th>Договоров</th><th>Сумма</th><th>Наценка</th><th>Средний чек</th></tr></thead>
            <tbody>{sales.map((s) => <tr key={s.key}><td>{monthLabel(s.key)}</td><td>{s.count}</td><td><Money v={s.total} /></td><td><Money v={s.markup} /></td><td><Money v={s.avg} /></td></tr>)}</tbody>
          </Table>
        </Card>
        <Card title="Просрочка по давности (сейчас)">
          <Table>
            <thead><tr><th>Срок</th><th>Договоров</th><th>Сумма</th></tr></thead>
            <tbody>{aging.map((b) => <tr key={b.label}><td>{b.label}</td><td>{b.count}</td><td><Money v={b.sum} className={b.sum ? "text-rose-600" : ""} /></td></tr>)}
              <tr><td className="font-semibold">Итого</td><td className="font-semibold">{aging.reduce((a, b) => a + b.count, 0)}</td><td className="font-semibold"><Money v={aging.reduce((a, b) => a + b.sum, 0)} /></td></tr></tbody>
          </Table>
          <p className="muted mt-2 text-xs">Только суммы по графику — штрафов и пени нет.</p>
        </Card>
        <Card title="Клиенты">
          <div className="mb-3 grid grid-cols-3 gap-2 text-sm">
            <div><div className="muted text-xs">Оформили за период</div><div className="text-lg font-semibold">{nvr.total}</div></div>
            <div><div className="muted text-xs">Новые</div><div className="text-lg font-semibold">{nvr.fresh}</div></div>
            <div><div className="muted text-xs">Повторные</div><div className="text-lg font-semibold">{nvr.repeat}</div></div>
          </div>
          <div className="mb-3 flex flex-wrap gap-2 text-xs">{grades.map(({ g, n }) => <span key={g} className="rounded-lg bg-slate-100 px-2 py-1 dark:bg-slate-800">{GRADE_LABEL[g]}: <b>{n}</b></span>)}</div>
          {risky.length > 0 && (
            <Table>
              <thead><tr><th>Рискованные</th><th>В срок</th><th>Не оплачено</th></tr></thead>
              <tbody>{risky.map((r) => <tr key={r.clientId}><td><Link className="link" href={"/clients/" + r.clientId}>{names.get(r.clientId)}</Link></td><td>{r.onTime} из {r.due}</td><td>{r.unpaid}</td></tr>)}</tbody>
            </Table>
          )}
        </Card>
        <Card title="Поставщики" actions={<Link href="/suppliers" className="link text-sm">Все →</Link>}>
          {sup.rows.length === 0 ? <p className="muted text-sm">Поставщиков нет</p> : (
            <Table>
              <thead><tr><th>Поставщик</th><th>Закуплено</th><th>Оплачено</th><th>Долг</th></tr></thead>
              <tbody>{sup.rows.filter((r) => r.purchased || r.paid).map((r) => <tr key={r.s.id}><td>{r.s.name}</td><td><Money v={r.purchased} /></td><td><Money v={r.paid} /></td><td><Money v={r.debt} className={r.debt > 0 ? "text-amber-600" : ""} /></td></tr>)}</tbody>
            </Table>
          )}
        </Card>
        <Card title="Инвесторы" className="lg:col-span-2" actions={<Link href="/investors" className="link text-sm">Все →</Link>}>
          {inv.length === 0 ? <p className="muted text-sm">Инвесторов нет</p> : (
            <Table>
              <thead><tr><th>Инвестор</th><th>Вложено</th><th>В договорах</th><th>Прибыль</th><th>Доходность</th><th>Выплачено</th><th>К выплате</th></tr></thead>
              <tbody>{inv.map(({ i, s }) => <tr key={i.id}><td>{i.name}</td><td><Money v={s.invested} /></td><td><Money v={s.inDeals} /></td><td><Money v={s.accrued} /></td><td>{s.invested ? formatBp(s.yieldBp) : "—"}</td><td><Money v={s.paidOut} /></td><td><Money v={s.payable} /></td></tr>)}</tbody>
            </Table>
          )}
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
