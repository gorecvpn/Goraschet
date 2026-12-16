import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Empty, Stat, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { investorBalance, collected } from "@/lib/stats";
import { formatBp, realizedProfit, shareOf } from "@/lib/money";
import { formatDate, todayDate, toISODate } from "@/lib/dates";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { appUrl } from "@/lib/url";
import { formatPhone } from "@/lib/normalize";
import { updateInvestor, investorTx, deleteInvestorTx } from "../actions";

export default async function InvestorPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const inv = await prisma.investor.findFirst({ where: { id, orgId: u.orgId } });
  if (!inv) notFound();
  const [contracts, txs, boxes] = await Promise.all([
    prisma.contract.findMany({ where: { orgId: u.orgId, investorId: inv.id }, include: { schedule: true, payments: true, client: true }, orderBy: { number: "desc" } }),
    prisma.cashTransaction.findMany({ where: { orgId: u.orgId, investorId: inv.id }, include: { cashbox: true }, orderBy: { date: "desc" } }),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } }),
  ]);
  const b = investorBalance(inv, contracts, txs);
  const link = appUrl("/i/" + inv.publicToken);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title={inv.name}
        subtitle={(inv.phone ? formatPhone(inv.phone) + " · " : "") + "доля прибыли " + formatBp(inv.profitShareBp)}
        actions={
          <>
            <Modal trigger="Вклад / выплата" title="Движение денег инвестора">
              <form action={investorTx.bind(null, inv.id)} className="space-y-3">
                <select name="kind" className="input"><option value="IN">Вклад инвестора (деньги пришли в кассу)</option><option value="OUT">Выплата инвестору (прибыль или возврат вклада)</option></select>
                <select name="cashboxId" className="input">{boxes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                <input name="amount" required inputMode="decimal" placeholder="Сумма, ₽" className="input" />
                <input name="date" type="date" required defaultValue={toISODate(todayDate())} className="input" />
                <input name="note" placeholder="Комментарий" className="input" />
                <SubmitButton>Записать</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="Изменить" title="Инвестор" triggerClass="btn-sec">
              <form action={updateInvestor.bind(null, inv.id)} className="space-y-3">
                <input name="name" defaultValue={inv.name} required className="input" />
                <input name="phone" defaultValue={inv.phone ?? ""} className="input" />
                <label className="block"><span className="label">Доля прибыли, %</span><input name="share" defaultValue={String(inv.profitShareBp / 100)} className="input" /></label>
                <textarea name="notes" defaultValue={inv.notes ?? ""} className="input" />
                <SubmitButton>Сохранить</SubmitButton>
              </form>
            </Modal>
          </>
        }
      />
      <div className="stagger grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Вложено" value={<Money v={b.invested} />} />
        <Stat label="Начислено прибыли" value={<Money v={b.accrued} />} tone="good" />
        <Stat label="Выплачено" value={<Money v={b.paidOut} />} />
        <Stat label="Баланс инвестора" value={<Money v={b.balance} />} hint="вклад + прибыль − выплаты" />
      </div>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card title="Договоры на его деньги" className="lg:col-span-2">
          {contracts.length === 0 ? <Empty>Назначьте инвестора в договоре</Empty> : (
            <Table>
              <thead><tr><th>№</th><th>Клиент</th><th>Сумма</th><th>Собрано</th><th>Его прибыль</th><th>Статус</th></tr></thead>
              <tbody>{contracts.map((c) => {
                const col = collected(c);
                return (
                  <tr key={c.id}>
                    <td><Link className="link" href={"/contracts/" + c.id}>{u.org.contractPrefix}{c.number}</Link></td>
                    <td>{c.client.fullName}</td>
                    <td><Money v={c.total} /></td>
                    <td><Money v={col} /></td>
                    <td><Money v={shareOf(realizedProfit(c, col), inv.profitShareBp)} className="text-emerald-600 dark:text-emerald-400" /></td>
                    <td><Badge>{CONTRACT_STATUS_LABEL[c.status]}</Badge></td>
                  </tr>
                );
              })}</tbody>
            </Table>
          )}
        </Card>
        <div className="space-y-4">
          <Card title="Кабинет инвестора">
            <p className="muted mb-2 text-sm">Инвестор видит вложения, долю прибыли и выплаты по ссылке.</p>
            <div className="flex flex-wrap gap-2"><CopyButton text={link} label="Скопировать ссылку" /><a href={"/i/" + inv.publicToken} target="_blank" className="btn-sec btn-sm">Открыть</a></div>
          </Card>
          <Card title="Движения">
            {txs.length === 0 ? <Empty>Нет движений</Empty> : (
              <ul className="space-y-2 text-sm">
                {txs.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-2">
                    <span><span className="muted">{formatDate(t.date)}</span> · {t.type === "INVESTOR_IN" ? "вклад" : t.type === "INVESTOR_OUT" ? "выплата" : "закупка"} · {t.cashbox.name}</span>
                    <span className="flex items-center gap-1"><Money v={t.amount} />{(t.type === "INVESTOR_IN" || t.type === "INVESTOR_OUT") && <form action={deleteInvestorTx.bind(null, inv.id, t.id)}><SubmitButton className="btn-sec btn-sm" confirm="Удалить?">✕</SubmitButton></form>}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
