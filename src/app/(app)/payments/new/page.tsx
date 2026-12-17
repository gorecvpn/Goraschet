import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope } from "@/lib/access";
import { PageHeader, Card, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { PaymentDesk, type DeskContract } from "@/components/PaymentDesk";
import { todayDate, toISODate } from "@/lib/dates";
import { overdueInfo } from "@/lib/money";
import { addPaymentAction } from "../../contracts/actions";

export const metadata = { title: "Принять оплату" };

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ contractId?: string; err?: string; ok?: string; done?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER", "CASHIER"]);
  const today = todayDate();
  const [contracts, cashboxes, done] = await Promise.all([
    prisma.contract.findMany({ where: { ...contractScope(u), status: "ACTIVE" }, include: { client: true, schedule: { orderBy: { index: "asc" } } }, orderBy: { number: "desc" } }),
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
    sp.done ? prisma.payment.findFirst({ where: { id: sp.done, orgId: u.orgId }, include: { contract: { include: { client: true } } } }) : null,
  ]);
  const opts: (DeskContract & { sort: number })[] = contracts.map((c) => {
    const i = overdueInfo(c.schedule, today);
    const dueToday = !!i.nextDue && i.nextDue.dueDate.getTime() === today.getTime();
    const nearest = i.overdueAmount + (dueToday || i.overdueAmount === 0 ? i.nextDue?.amount ?? 0 : 0);
    const label = u.org.contractPrefix + c.number + " · " + c.productName;
    const upcoming = c.schedule.filter((s) => s.paidAmount < s.amount).slice(0, 4).map((s) => ({ date: toISODate(s.dueDate), left: s.amount - s.paidAmount }));
    // очередь: просрочка (сумма × дни), потом «сегодня», потом по ближайшей дате
    const sort = i.overdueAmount > 0 ? 3e15 + i.overdueAmount * Math.max(1, i.overdueDays) : dueToday ? 2e15 : 1e15 - (i.nextDue?.dueDate.getTime() ?? 9e14) / 1000;
    return { id: c.id, label, client: c.client.fullName, phone: c.client.phone, search: (label + " " + c.client.fullName + " " + c.client.phone).toLowerCase(), overdue: i.overdueAmount, overdueDays: i.overdueDays, dueToday, nearest, remaining: i.remaining, upcoming, sort };
  }).sort((a, b) => b.sort - a.sort);
  return (
    <div className="max-w-5xl">
      <Flash err={sp.err} />
      <PageHeader title="Касса: принять оплату" />
      {done && (
        <div className="page-enter mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <span>Принято <Money v={done.amount} /> — {done.contract.client.fullName}, {u.org.contractPrefix}{done.contract.number}. Следующий клиент?</span>
          <span className="flex gap-2"><Link href={"/payments/" + done.id + "/receipt"} className="btn btn-sm">Квитанция</Link><Link href={"/contracts/" + done.contractId} className="btn-sec btn-sm">Договор</Link></span>
        </div>
      )}
      <Card>
        {cashboxes.length === 0 ? <p className="muted text-sm">Нет доступных касс. Попросите владельца назначить вам кассу.</p> : (
          <form action={addPaymentAction} className="space-y-3">
            <input type="hidden" name="back" value="/payments/new" />
            <PaymentDesk contracts={opts} initial={sp.contractId} />
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="block"><span className="label">Касса</span><select name="cashboxId" className="input">{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="block"><span className="label">Дата</span><input name="date" type="date" required defaultValue={toISODate(today)} className="input" /></label>
              <label className="block"><span className="label">Комментарий</span><input name="note" className="input" /></label>
            </div>
            <SubmitButton className="btn w-full py-2.5">Принять оплату</SubmitButton>
          </form>
        )}
      </Card>
    </div>
  );
}
