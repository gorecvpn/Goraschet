import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Empty } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { investorBalance } from "@/lib/stats";
import { formatBp } from "@/lib/money";
import { createInvestor } from "./actions";

export const metadata = { title: "Инвесторы" };

export default async function InvestorsPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const [investors, contracts, txs] = await Promise.all([
    prisma.investor.findMany({ where: { orgId: u.orgId }, orderBy: { createdAt: "asc" } }),
    prisma.contract.findMany({ where: { orgId: u.orgId, investorId: { not: null } }, include: { schedule: true, payments: true } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId, investorId: { not: null } }, select: { type: true, amount: true, investorId: true } }),
  ]);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Инвесторы"
        subtitle="Партнёрство по прибыли (мудараба): инвестор получает оговорённую долю фактической прибыли, а не фиксированный процент"
        actions={
          <Modal trigger="+ Инвестор" title="Новый инвестор">
            <form action={createInvestor} className="space-y-3">
              <input name="name" required placeholder="Имя" className="input" />
              <input name="phone" placeholder="Телефон" className="input" />
              <label className="block"><span className="label">Доля прибыли по его договорам, %</span><input name="share" required inputMode="decimal" placeholder="50" className="input" /></label>
              <textarea name="notes" placeholder="Условия, заметки" className="input" />
              <SubmitButton>Добавить</SubmitButton>
            </form>
          </Modal>
        }
      />
      <Card>
        {investors.length === 0 ? <Empty>Инвесторов нет</Empty> : (
          <Table>
            <thead><tr><th>Инвестор</th><th>Доля</th><th>Вложено</th><th>Начислено прибыли</th><th>Выплачено</th><th>К выплате / в обороте</th></tr></thead>
            <tbody>
              {investors.map((i) => {
                const b = investorBalance(i, contracts, txs);
                return (
                  <tr key={i.id}>
                    <td><Link href={"/investors/" + i.id} className="link font-medium">{i.name}</Link></td>
                    <td>{formatBp(i.profitShareBp)}</td>
                    <td><Money v={b.invested} /></td>
                    <td><Money v={b.accrued} className="text-emerald-600 dark:text-emerald-400" /></td>
                    <td><Money v={b.paidOut} /></td>
                    <td><Money v={b.balance} className="font-semibold" /></td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
