import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money, Stat, Table, Badge, Empty } from "@/components/ui";
import { collected, contractState } from "@/lib/stats";
import { formatBp } from "@/lib/money";
import { formatDate, todayDate } from "@/lib/dates";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { summarizeInvestor, PPM } from "@/lib/investors";

export const dynamic = "force-dynamic";
export const metadata = { title: "Кабинет инвестора", robots: { index: false } };

export default async function InvestorCabinet({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.investor.findUnique({ where: { publicToken: token }, include: { org: true } });
  if (!inv) notFound();
  const [contracts, txs] = await Promise.all([
    prisma.contract.findMany({ where: { orgId: inv.orgId, OR: [{ investorId: inv.id }, { fundings: { some: { investorId: inv.id } } }] }, include: { schedule: true, payments: true, fundings: true }, orderBy: { number: "desc" } }),
    prisma.cashTransaction.findMany({ where: { investorId: inv.id, type: { in: ["INVESTOR_IN", "INVESTOR_OUT"] } }, orderBy: { date: "desc" } }),
  ]);
  const b = summarizeInvestor(inv, contracts, txs);
  const byId = new Map(contracts.map((c) => [c.id, c]));
  const today = todayDate();
  return (
    <PublicShell org={inv.org.name}>
      <div className="sber-banner mb-6 p-6 sm:p-7">
        <div className="relative z-10">
          <span className="inline-block rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200">
            Кабинет инвестора · Доля фактической прибыли
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">{inv.name}</h1>
          <p className="mt-1.5 max-w-2xl text-sm text-emerald-100/80">
            Вы получаете долю фактической прибыли по договорам, в которые вложены ваши деньги. Процентов на вклад нет: прибыль появляется только из реально полученных оплат.
          </p>
        </div>
      </div>

      <div className="stagger grid grid-cols-2 gap-3.5 sm:grid-cols-4">
        <Stat accent="sky" label="Вложено" value={<Money v={b.invested} />} />
        <Stat accent="mint" label="Ваша прибыль" value={<Money v={b.accrued} />} tone="good" />
        <Stat accent="peach" label="Выплачено" value={<Money v={b.paidOut} />} />
        <Stat accent="lavender" label="Баланс" value={<Money v={b.balance} />} />
        <Stat label="Работает в договорах" value={<Money v={b.inDeals} />} />
        <Stat label="Свободно" value={<Money v={Math.max(0, b.free)} />} />
        <Stat label="К выплате" value={<Money v={b.payable} />} />
        <Stat label="Доходность" value={b.invested ? formatBp(b.yieldBp) : "—"} hint="прибыль к вкладу" />
      </div>

      <Card title="Договоры" className="mt-5">
        {b.positions.length === 0 ? <Empty>Ваши деньги пока не вложены ни в один договор</Empty> : (
        <Table>
          <thead><tr><th>№</th><th>Ваши деньги</th><th>Собрано</th><th>Ваша прибыль</th><th>Статус</th></tr></thead>
          <tbody>{b.positions.map((p) => { const c = byId.get(p.contractId)!; const st = contractState(c, today); return (
            <tr key={c.id}>
              <td className="font-semibold">{inv.org.contractPrefix}{c.number}<div className="muted text-xs font-normal">{(p.sharePpm / (PPM / 100)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% договора · {formatBp(p.profitShareBp)} прибыли</div></td>
              <td><Money v={p.capital} className="font-semibold" /><div className="muted text-xs">в работе <Money v={p.inDeal} /></div></td>
              <td><Money v={collected(c)} /></td>
              <td><Money v={p.profit} className="font-semibold text-[#148f47] dark:text-emerald-400" /></td>
              <td>{inv.org.investorShowOverdue && c.status === "ACTIVE" && st.overdueAmount > 0 ? <Badge tone="amber">задержка оплаты {st.overdueDays} дн.</Badge> : <Badge>{CONTRACT_STATUS_LABEL[c.status]}</Badge>}</td>
            </tr>
          ); })}</tbody>
        </Table>
        )}
      </Card>
      <Card title="Вклады и выплаты" className="mt-4">
        {txs.length === 0 ? <Empty>Движений пока нет</Empty> : (
        <ul className="space-y-2 text-sm">{txs.map((t) => <li key={t.id} className="flex items-center justify-between gap-2"><span className="muted">{formatDate(t.date)} · {t.type === "INVESTOR_IN" ? "вклад" : "выплата"}</span><Money v={Math.abs(t.amount)} className="font-semibold" /></li>)}</ul>
        )}
      </Card>
    </PublicShell>
  );
}
