import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money, Badge, Progress, Table } from "@/components/ui";
import { todayDate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";

export const dynamic = "force-dynamic";
export const metadata = { title: "Мой график платежей", robots: { index: false } };

export default async function ClientCabinet({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const client = await prisma.client.findUnique({
    where: { publicToken: token },
    include: { org: true, contracts: { where: { status: { not: "CANCELLED" } }, include: { schedule: { orderBy: { index: "asc" } }, payments: { orderBy: { date: "desc" } } }, orderBy: { createdAt: "desc" } } },
  });
  if (!client) notFound();
  const today = todayDate();
  const req = client.org.requisites[0];
  return (
    <PublicShell org={client.org.name}>
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">Ассаляму алейкум, {client.fullName.split(" ")[1] ?? client.fullName}!</h1>
      <p className="muted mb-5 text-sm">Здесь ваш график платежей и все оплаты.</p>
      {client.contracts.length === 0 && <Card>Активных договоров нет.</Card>}
      <div className="space-y-4">
        {client.contracts.map((c) => {
          const s = contractState(c, today);
          return (
            <Card key={c.id} title={"Договор " + client.org.contractPrefix + c.number + " — " + c.productName} actions={<Badge tone={c.status === "ACTIVE" ? (s.overdueAmount ? "red" : "green") : "blue"}>{s.overdueAmount && c.status === "ACTIVE" ? "Есть просрочка" : CONTRACT_STATUS_LABEL[c.status]}</Badge>}>
              <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><div className="muted text-xs">Сумма</div><Money v={c.total} className="font-semibold" /></div>
                <div><div className="muted text-xs">Оплачено</div><Money v={s.collected} className="font-semibold text-emerald-600" /></div>
                <div><div className="muted text-xs">Осталось</div><Money v={s.remaining} className="font-semibold" /></div>
                <div><div className="muted text-xs">Следующий платёж</div>{s.nextDue ? <><Money v={s.nextDue.amount} className="font-semibold" /> <span className="muted text-xs">{formatDate(s.nextDue.dueDate)}</span></> : "—"}</div>
              </div>
              <Progress value={s.collected} max={c.total - c.payoffDiscount} />
              {s.overdueAmount > 0 && <p className="mt-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">Не оплачено в срок: <Money v={s.overdueAmount} />. Сумма договора от этого не увеличивается.</p>}
              <h3 className="mb-1 mt-4 text-sm font-semibold">График</h3>
              <Table>
                <tbody>{c.schedule.map((it) => (
                  <tr key={it.id}><td className="muted">{it.index}</td><td>{formatDate(it.dueDate)}</td><td><Money v={it.amount} /></td><td>{it.paidAmount >= it.amount ? <Badge tone="green">оплачен</Badge> : it.dueDate < today ? <Badge tone="red">не оплачен</Badge> : it.paidAmount > 0 ? <Badge tone="amber">частично</Badge> : <Badge>ожидается</Badge>}</td></tr>
                ))}</tbody>
              </Table>
              {c.payments.length > 0 && (
                <>
                  <h3 className="mb-1 mt-4 text-sm font-semibold">Оплаты</h3>
                  <ul className="space-y-1 text-sm">{c.payments.map((p) => <li key={p.id} className="flex justify-between"><span className="muted">{formatDate(p.date)} · {PAYMENT_KIND_LABEL[p.kind]}</span><Money v={p.amount} /></li>)}</ul>
                </>
              )}
            </Card>
          );
        })}
      </div>
      {req && <Card title="Реквизиты для оплаты" className="mt-4"><p className="whitespace-pre-wrap text-sm">{req}</p></Card>}
      {client.org.phone && <p className="muted mt-4 text-center text-sm">Вопросы: <a className="link" href={"tel:+" + client.org.phone}>+{client.org.phone}</a></p>}
    </PublicShell>
  );
}
