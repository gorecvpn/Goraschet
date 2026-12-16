import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope } from "@/lib/access";
import { PageHeader, Card } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { PaymentPicker } from "@/components/PaymentPicker";
import { todayDate, toISODate } from "@/lib/dates";
import { overdueInfo } from "@/lib/money";
import { addPaymentAction } from "../../contracts/actions";

export const metadata = { title: "Принять оплату" };

export default async function NewPayment({ searchParams }: { searchParams: Promise<{ contractId?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const [contracts, cashboxes] = await Promise.all([
    prisma.contract.findMany({ where: { ...contractScope(u), status: "ACTIVE" }, include: { client: true, schedule: true }, orderBy: { number: "desc" } }),
    prisma.cashbox.findMany({ where: cashboxScope(u) }),
  ]);
  const opts = contracts.map((c) => {
    const i = overdueInfo(c.schedule, today);
    const due = i.overdueAmount > 0 ? i.overdueAmount : i.nextDue?.amount ?? 0;
    const label = u.org.contractPrefix + c.number + " · " + c.client.fullName + " · " + c.productName;
    return { id: c.id, label, due, search: (label + " " + c.client.phone).toLowerCase() };
  });
  return (
    <div className="max-w-xl">
      <Flash err={sp.err} />
      <PageHeader title="Принять оплату" />
      <Card>
        {cashboxes.length === 0 ? <p className="muted text-sm">Нет доступных касс. Попросите владельца назначить вам кассу.</p> : (
          <form action={addPaymentAction} className="space-y-3">
            <input type="hidden" name="back" value="/payments/new" />
            <PaymentPicker contracts={opts} initial={sp.contractId} />
            <div className="grid grid-cols-2 gap-2">
              <label className="block"><span className="label">Касса</span><select name="cashboxId" className="input">{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="block"><span className="label">Дата</span><input name="date" type="date" required defaultValue={toISODate(today)} className="input" /></label>
            </div>
            <input name="note" placeholder="Комментарий" className="input" />
            <SubmitButton className="btn w-full py-2.5">Принять оплату</SubmitButton>
          </form>
        )}
      </Card>
    </div>
  );
}
