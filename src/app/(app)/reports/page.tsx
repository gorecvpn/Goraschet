import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Stat } from "@/components/ui";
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
          {byManager.length === 0 ? <p className="muted text-sm">Нет данных за период</p> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
              {byManager.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.name}</div>
                    <div className="muted truncate text-xs">
                      Договоров: {r.issued} · <Money v={r.issuedSum} /> · портфель <Money v={r.portfolio} />
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold text-[#148f47] dark:text-emerald-400"><Money v={r.collected} /></div>
                    {r.overdue > 0 ? (
                      <div className="text-xs text-rose-600 dark:text-rose-400">проср. <Money v={r.overdue} /></div>
                    ) : (
                      <div className="muted text-xs">собрано</div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Движение денег (ДДС)">
          <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
            {[...flow.entries()].map(([k, v]) => (
              <li key={k} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                <span className="min-w-0 truncate">{CASH_TX_LABEL[k as keyof typeof CASH_TX_LABEL]}</span>
                <Money v={v} className={"shrink-0 font-semibold " + (v < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")} />
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 pt-2.5 font-semibold">
              <span>Итого</span>
              <Money v={[...flow.values()].reduce((a, b) => a + b, 0)} />
            </li>
          </ul>
        </Card>
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card title="Продажи по месяцам">
          <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
            {sales.map((s) => (
              <li key={s.key} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="font-medium">{monthLabel(s.key)}</div>
                  <div className="muted text-xs">Договоров: {s.count} · ср. чек <Money v={s.avg} /></div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <div className="font-semibold"><Money v={s.total} /></div>
                  <div className="muted text-xs">наценка <Money v={s.markup} /></div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
        <Card title="Просрочка по давности (сейчас)">
          <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
            {aging.map((b) => (
              <li key={b.label} className="flex items-center justify-between gap-3 py-2 first:pt-0">
                <div>
                  <span className="font-medium">{b.label}</span>
                  <span className="muted ml-2 text-xs">{b.count} дог.</span>
                </div>
                <Money v={b.sum} className={"font-semibold " + (b.sum ? "text-rose-600 dark:text-rose-400" : "")} />
              </li>
            ))}
            <li className="flex items-center justify-between gap-3 pt-2.5 font-semibold">
              <span>Итого ({aging.reduce((a, b) => a + b.count, 0)} дог.)</span>
              <Money v={aging.reduce((a, b) => a + b.sum, 0)} />
            </li>
          </ul>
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
            <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
              {risky.map((r) => (
                <li key={r.clientId} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
                  <Link className="link truncate font-medium" href={"/clients/" + r.clientId}>{names.get(r.clientId)}</Link>
                  <span className="muted shrink-0 text-xs">в срок {r.onTime}/{r.due} · не опл. {r.unpaid}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Поставщики" actions={<Link href="/suppliers" className="link text-sm">Все →</Link>}>
          {sup.rows.length === 0 ? <p className="muted text-sm">Поставщиков нет</p> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
              {sup.rows.filter((r) => r.purchased || r.paid).map((r) => (
                <li key={r.s.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{r.s.name}</div>
                    <div className="muted text-xs">Зак. <Money v={r.purchased} /> · опл. <Money v={r.paid} /></div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <Money v={r.debt} className={"font-semibold " + (r.debt > 0 ? "text-amber-600 dark:text-amber-400" : "")} />
                    <div className="muted text-xs">{r.debt > 0 ? "долг" : "оплачено"}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Инвесторы" className="lg:col-span-2" actions={<Link href="/investors" className="link text-sm">Все →</Link>}>
          {inv.length === 0 ? <p className="muted text-sm">Инвесторов нет</p> : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
              {inv.map(({ i, s }) => (
                <li key={i.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                  <div className="min-w-0 flex-1">
                    <Link href={"/investors/" + i.id} className="link truncate font-medium">{i.name}</Link>
                    <div className="muted truncate text-xs">
                      Вложено <Money v={s.invested} /> · в договорах <Money v={s.inDeals} /> · дох. {s.invested ? formatBp(s.yieldBp) : "—"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="font-semibold text-emerald-600 dark:text-emerald-400">+<Money v={s.accrued} /></div>
                    <div className="muted text-xs">выпл. <Money v={s.paidOut} />{s.payable > 0 ? <> · к выпл. <Money v={s.payable} /></> : null}</div>
                  </div>
                </li>
              ))}
            </ul>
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
