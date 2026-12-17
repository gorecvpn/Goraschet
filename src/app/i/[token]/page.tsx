import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money, Stat, Table, Badge } from "@/components/ui";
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
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">{inv.name}</h1>
      <p className="muted mb-5 text-sm">Вы получаете долю фактической прибыли по договорам, в которые вложены ваши деньги. Процентов на вклад нет: прибыль появляется только из реально полученных оплат.</p>
      <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Вложено" value={<Money v={b.invested} />} />
        <Stat label="Ваша прибыль" value={<Money v={b.accrued} />} tone="good" />
        <Stat label="Выплачено" value={<Money v={b.paidOut} />} />
        <Stat label="Баланс" value={<Money v={b.balance} />} />
        <Stat label="Работает в договорах" value={<Money v={b.inDeals} />} />
        <Stat label="Свободно" value={<Money v={Math.max(0, b.free)} />} />
        <Stat label="К выплате" value={<Money v={b.payable} />} />
        <Stat label="Доходность" value={b.invested ? formatBp(b.yieldBp) : "—"} hint="прибыль к вкладу" />
      </div>
      <Card title="Договоры" className="mt-4">
        <Table>
          <thead><tr><th>№</th><th>Ваши деньги</th><th>Собрано</th><th>Ваша прибыль</th><th>Статус</th></tr></thead>
          <tbody>{b.positions.map((p) => { const c = byId.get(p.contractId)!; const st = contractState(c, today); return (
            <tr key={c.id}>
              <td>{inv.org.contractPrefix}{c.number}<div className="muted text-xs">{(p.sharePpm / (PPM / 100)).toLocaleString("ru-RU", { maximumFractionDigits: 1 })}% договора · {formatBp(p.profitShareBp)} прибыли</div></td>
              <td><Money v={p.capital} /><div className="muted text-xs">в работе <Money v={p.inDeal} /></div></td>
              <td><Money v={collected(c)} /></td>
              <td><Money v={p.profit} /></td>
              <td>{inv.org.investorShowOverdue && c.status === "ACTIVE" && st.overdueAmount > 0 ? <Badge tone="amber">задержка оплаты {st.overdueDays} дн.</Badge> : <Badge>{CONTRACT_STATUS_LABEL[c.status]}</Badge>}</td>
            </tr>
          ); })}</tbody>
        </Table>
      </Card>
      <Card title="Вклады и выплаты" className="mt-4">
        <ul className="space-y-1 text-sm">{txs.map((t) => <li key={t.id} className="flex justify-between"><span className="muted">{formatDate(t.date)} · {t.type === "INVESTOR_IN" ? "вклад" : "выплата"}</span><Money v={Math.abs(t.amount)} /></li>)}</ul>
      </Card>
    </PublicShell>
  );
}
