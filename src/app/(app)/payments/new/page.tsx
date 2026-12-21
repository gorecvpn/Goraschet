import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope } from "@/lib/access";
import { type DeskContract } from "@/components/PaymentDesk";
import { PaymentCashierView } from "@/components/views/PaymentCashierView";
import { todayDate, toISODate } from "@/lib/dates";
import { overdueInfo } from "@/lib/money";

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
    <PaymentCashierView
      contracts={opts}
      initial={sp.contractId}
      cashboxes={cashboxes.map((b) => ({ id: b.id, name: b.name }))}
      today={toISODate(today)}
      err={sp.err}
      formKey={sp.done ?? "new"}
      done={done ? { paymentId: done.id, contractId: done.contractId, amount: done.amount, clientName: done.contract.client.fullName, contractLabel: u.org.contractPrefix + done.contract.number } : null}
    />
  );
}
