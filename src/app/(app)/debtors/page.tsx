import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canTakePayments } from "@/lib/access";
import { PageHeader, Money, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { todayDate, formatDate, toISODate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { contractState } from "@/lib/stats";
import { formatPhone, normalizePhone } from "@/lib/normalize";
import { addContact, remindNow } from "../contracts/actions";
import { debtorStatus, riskScore } from "@/lib/debtors";
import { DebtorsList, type DebtorRow } from "@/components/lists/DebtorsList";

export const metadata = { title: "Должники" };

export default async function DebtorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; min?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const rawTab = sp.tab ?? "all";
  const tab = rawTab === "overdue" ? "all" : rawTab;
  const today = todayDate();
  const canPay = canTakePayments(u);
  const contracts = await prisma.contract.findMany({
    where: { ...contractScope(u), status: "ACTIVE" },
    include: { client: true, schedule: true, payments: true, manager: true, contacts: { orderBy: { createdAt: "desc" }, take: 20 } },
  });
  const rows = contracts.map((c) => {
    const s = contractState(c, today);
    const lastContact = c.contacts[0] ?? null;
    const ds = debtorStatus({ overdueAmount: s.overdueAmount, contacts: c.contacts, payments: c.payments, today });
    const promise = ds.promise && !ds.promiseKept ? ds.promise : null;
    const brokenPromise = ds.broken;
    const dueToday = c.schedule.find((it) => it.dueDate.getTime() === today.getTime() && it.paidAmount < it.amount);
    return { c, s, lastContact, promise, brokenPromise, dueToday, ds, risk: riskScore(s.overdueAmount, s.overdueDays) };
  });
  const minDays = parseInt(sp.min ?? "0", 10) || 0;
  const overdue = rows.filter((r) => r.s.overdueAmount > 0).sort((a, b) => b.risk - a.risk);
  const totalOverdue = overdue.reduce((a, r) => a + r.s.overdueAmount, 0);
  const buckets = [
    [1, 7],
    [8, 30],
    [31, 90],
    [91, 100000],
  ].map(([a, b]) => ({
    label: b > 9999 ? "90+ дн." : a + "–" + b + " дн.",
    sum: overdue.filter((r) => r.s.overdueDays >= a && r.s.overdueDays <= b).reduce((s, r) => s + r.s.overdueAmount, 0),
  }));

  const list: DebtorRow[] = rows
    .filter((r) => r.s.overdueAmount > 0 || !!r.dueToday || r.ds.promised || r.ds.contactToday)
    .map(({ c, s, lastContact, promise, brokenPromise, dueToday, ds, risk }) => ({
      id: c.id,
      clientId: c.clientId,
      name: c.client.fullName,
      phone: normalizePhone(c.client.phone),
      phoneFmt: formatPhone(c.client.phone),
      number: u.org.contractPrefix + c.number,
      product: c.productName,
      overdueAmount: s.overdueAmount,
      dueTodayAmount: dueToday ? dueToday.amount - dueToday.paidAmount : 0,
      overdueDays: s.overdueDays,
      risk,
      lastContact: lastContact ? formatDate(lastContact.createdAt) : null,
      lastContactText: lastContact?.text ?? null,
      promise: promise?.promiseDate ? formatDate(promise.promiseDate) : null,
      promiseAmount: promise?.promiseAmount ? formatRub(promise.promiseAmount) : null,
      broken: brokenPromise,
      reason: ds.reason ?? null,
      manager: c.manager?.name ?? null,
      inOverdue: s.overdueAmount > 0,
      inCall: ds.contactToday,
      inNoContact: s.overdueAmount > 0 && c.contacts.length === 0,
      inPromises: ds.promised,
      inBroken: brokenPromise && s.overdueAmount > 0,
      inToday: !!dueToday,
    }));

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Должники"
        subtitle={"Всего просрочено: " + formatRub(totalOverdue) + " · без штрафов и пеней"}
        actions={u.role === "OWNER" && <a href="/api/export/debtors?format=xlsx" className="btn-sec">Excel</a>}
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {buckets.map((b) => (
          <Stat key={b.label} label={"Просрочка " + b.label} value={<Money v={b.sum} />} tone={b.sum ? "bad" : "default"} />
        ))}
      </div>
      <DebtorsList
        rows={list}
        initialTab={tab}
        initialMin={minDays}
        canPay={canPay}
        todayIso={toISODate(today)}
        backBase="/debtors"
        addContact={addContact}
        remindNow={remindNow}
      />
    </div>
  );
}
