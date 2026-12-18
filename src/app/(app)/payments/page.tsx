import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { todayDate, startOfMonth, parseDate, toISODate, formatDate } from "@/lib/dates";
import { PAYMENT_KIND_LABEL } from "@/lib/contracts";

export const metadata = { title: "Оплаты" };

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<{ from?: string; to?: string; cashbox?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const safe = (s: string | undefined, d: Date) => { try { return s ? parseDate(s) : d; } catch { return d; } };
  const from = safe(sp.from, startOfMonth(today));
  const to = safe(sp.to, today);
  const cashboxes = await prisma.cashbox.findMany({ where: cashboxScope(u) });
  const list = await prisma.payment.findMany({
    where: { orgId: u.orgId, contract: { ...contractScope(u), status: { not: "CANCELLED" } }, date: { gte: from, lte: to }, ...(sp.cashbox ? { cashboxId: sp.cashbox } : {}), ...(u.role === "CASHIER" ? { cashboxId: { in: cashboxes.map((b) => b.id) } } : {}) },
    include: { contract: { include: { client: true } }, cashbox: true, user: true },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 1000,
  });
  const total = list.reduce((s, p) => s + p.amount, 0);
  const byBox = new Map<string, number>();
  for (const p of list) byBox.set(p.cashbox?.name ?? "Без кассы (перенос)", (byBox.get(p.cashbox?.name ?? "Без кассы (перенос)") ?? 0) + p.amount);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Оплаты" subtitle={formatDate(from) + " — " + formatDate(to)} actions={<><Link href="/payments/new" className="btn">+ Принять оплату</Link>{u.role === "OWNER" && <a href={"/api/export/payments?format=xlsx&from=" + toISODate(from) + "&to=" + toISODate(to)} className="btn-sec">Excel</a>}</>} />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего за период" value={<Money v={total} />} tone="good" hint={list.length + " оплат"} />
        {[...byBox.entries()].slice(0, 3).map(([k, v]) => <Stat key={k} label={k} value={<Money v={v} />} />)}
      </div>
      <Card>
        <form className="mb-3 grid gap-2 sm:grid-cols-4">
          <input type="date" name="from" defaultValue={toISODate(from)} className="input" />
          <input type="date" name="to" defaultValue={toISODate(to)} className="input" />
          <select name="cashbox" defaultValue={sp.cashbox ?? ""} className="input"><option value="">Все кассы</option>{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <button className="btn-sec">Показать</button>
        </form>
        {list.length === 0 ? <Empty>Оплат за период нет</Empty> : (
          <Table>
            <thead><tr><th>Дата</th><th>Клиент</th><th>Договор</th><th className="text-right">Сумма</th><th className="hidden sm:table-cell">Вид</th><th className="hidden md:table-cell">Касса</th><th className="hidden lg:table-cell">Принял</th></tr></thead>
            <tbody>
              {list.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap">{formatDate(p.date)}</td>
                  <td>{p.contract.client.fullName}</td>
                  <td><Link className="link" href={"/contracts/" + p.contractId}>{u.org.contractPrefix}{p.contract.number}</Link></td>
                  <td className="text-right"><Link href={"/payments/" + p.id + "/receipt"}><Money v={p.amount} className="font-semibold text-[#148f47] dark:text-emerald-400" /></Link></td>
                  <td className="hidden sm:table-cell">{PAYMENT_KIND_LABEL[p.kind]}</td>
                  <td className="hidden md:table-cell">{p.cashbox?.name ?? "—"}</td>
                  <td className="muted hidden lg:table-cell">{p.user?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
