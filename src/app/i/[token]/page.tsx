import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money, Stat, Table, Badge } from "@/components/ui";
import { investorBalance, collected } from "@/lib/stats";
import { formatBp, realizedProfit, shareOf } from "@/lib/money";
import { formatDate } from "@/lib/dates";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Кабинет инвестора", robots: { index: false } };

export default async function InvestorCabinet({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const inv = await prisma.investor.findUnique({ where: { publicToken: token }, include: { org: true } });
  if (!inv) notFound();
  const [contracts, txs] = await Promise.all([
    prisma.contract.findMany({ where: { investorId: inv.id }, include: { schedule: true, payments: true }, orderBy: { number: "desc" } }),
    prisma.cashTransaction.findMany({ where: { investorId: inv.id, type: { in: ["INVESTOR_IN", "INVESTOR_OUT"] } }, orderBy: { date: "desc" } }),
  ]);
  const b = investorBalance(inv, contracts, txs);
  return (
    <PublicShell org={inv.org.name}>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">{inv.name}</h1>
      <p className="muted mb-5 text-sm">Ваша доля прибыли — {formatBp(inv.profitShareBp)} от фактической прибыли по договорам на ваши средства.</p>
      <div className="stagger grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Вложено" value={<Money v={b.invested} />} />
        <Stat label="Ваша прибыль" value={<Money v={b.accrued} />} tone="good" />
        <Stat label="Выплачено" value={<Money v={b.paidOut} />} />
        <Stat label="Баланс" value={<Money v={b.balance} />} />
      </div>
      <Card title="Договоры" className="mt-4">
        <Table>
          <thead><tr><th>№</th><th>Сумма</th><th>Собрано</th><th>Ваша прибыль</th><th>Статус</th></tr></thead>
          <tbody>{contracts.map((c) => { const col = collected(c); return (
            <tr key={c.id}><td>{inv.org.contractPrefix}{c.number}</td><td><Money v={c.total} /></td><td><Money v={col} /></td><td><Money v={shareOf(realizedProfit(c, col), inv.profitShareBp)} /></td><td><Badge>{CONTRACT_STATUS_LABEL[c.status]}</Badge></td></tr>
          ); })}</tbody>
        </Table>
      </Card>
      <Card title="Вклады и выплаты" className="mt-4">
        <ul className="space-y-1 text-sm">{txs.map((t) => <li key={t.id} className="flex justify-between"><span className="muted">{formatDate(t.date)} · {t.type === "INVESTOR_IN" ? "вклад" : "выплата"}</span><Money v={Math.abs(t.amount)} /></li>)}</ul>
      </Card>
    </PublicShell>
  );
}
