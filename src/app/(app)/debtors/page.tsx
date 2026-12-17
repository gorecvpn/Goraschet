import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { formatPhone } from "@/lib/normalize";
import { remindNow } from "../contracts/actions";
import { debtorStatus, riskScore } from "@/lib/debtors";

export const metadata = { title: "Должники" };

export default async function DebtorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; min?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const tab = sp.tab ?? "overdue";
  const today = todayDate();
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
  const overdue = rows.filter((r) => r.s.overdueAmount > 0 && r.s.overdueDays >= minDays).sort((a, b) => b.s.overdueDays - a.s.overdueDays);
  const today_ = rows.filter((r) => r.dueToday);
  const call = rows.filter((r) => r.ds.contactToday).sort((a, b) => Number(b.ds.broken) - Number(a.ds.broken) || b.risk - a.risk);
  const noContact = rows.filter((r) => r.ds.noContact).sort((a, b) => b.risk - a.risk);
  const promises = rows.filter((r) => r.ds.promised).sort((a, b) => a.promise!.promiseDate!.getTime() - b.promise!.promiseDate!.getTime());
  const broken = rows.filter((r) => r.brokenPromise && r.s.overdueAmount > 0);
  const shown = tab === "call" ? call : tab === "nocontact" ? noContact : tab === "today" ? today_ : tab === "promises" ? promises : tab === "broken" ? broken : overdue;
  const totalOverdue = overdue.reduce((a, r) => a + r.s.overdueAmount, 0);
  const buckets = [[1, 7], [8, 30], [31, 90], [91, 100000]].map(([a, b]) => ({ label: b > 9999 ? "90+ дн." : a + "–" + b + " дн.", sum: overdue.filter((r) => r.s.overdueDays >= a && r.s.overdueDays <= b).reduce((s, r) => s + r.s.overdueAmount, 0) }));
  const tabs = [["overdue", "Просрочка", overdue.length], ["call", "Позвонить сегодня", call.length], ["nocontact", "Давно без связи", noContact.length], ["today", "Платят сегодня", today_.length], ["promises", "Обещания", promises.length], ["broken", "Нарушили обещание", broken.length]] as const;
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Должники" subtitle={"Всего просрочено: " + (totalOverdue / 100).toLocaleString("ru-RU") + " ₽ · без штрафов и процентов"} actions={u.role === "OWNER" && <a href="/api/export/debtors?format=xlsx" className="btn-sec">Excel</a>} />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {buckets.map((b) => <Stat key={b.label} label={"Просрочка " + b.label} value={<Money v={b.sum} />} tone={b.sum ? "bad" : "default"} />)}
      </div>
      <div className="no-print mb-3 flex gap-1 overflow-x-auto">
        {tabs.map(([k, l, n]) => (
          <Link key={k} href={"/debtors?tab=" + k} className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm transition " + (tab === k ? "bg-brand-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l} <span className="opacity-70">{n}</span></Link>
        ))}
      </div>
      <Card>
        {shown.length === 0 ? <Empty>Список пуст</Empty> : (
          <Table>
            <thead><tr><th>Клиент</th><th>Договор</th><th>{tab === "today" ? "К оплате" : "Просрочено"}</th><th>Дней</th><th className="hidden md:table-cell">Последний контакт</th><th className="hidden lg:table-cell">Ответственный</th><th className="hidden sm:table-cell">Обещание</th><th className="no-print"></th></tr></thead>
            <tbody>
              {shown.map(({ c, s, lastContact, promise, brokenPromise, dueToday, ds }) => (
                <tr key={c.id}>
                  <td><div className="font-medium">{c.client.fullName}</div><a href={"tel:+" + c.client.phone} className="muted text-xs">{formatPhone(c.client.phone)}</a></td>
                  <td><Link href={"/contracts/" + c.id} className="link">{u.org.contractPrefix}{c.number}</Link><div className="muted text-xs">{c.manager?.name}</div></td>
                  <td><Money v={tab === "today" && dueToday ? dueToday.amount - dueToday.paidAmount + s.overdueAmount : s.overdueAmount} className="font-semibold text-rose-600 dark:text-rose-400" /></td>
                  <td>{s.overdueDays ? <Badge tone={s.overdueDays > 30 ? "red" : "amber"}>{s.overdueDays}</Badge> : "—"}</td>
                  <td className="muted hidden text-xs md:table-cell">{lastContact ? formatDate(lastContact.createdAt) + (lastContact.text ? " · " + lastContact.text.slice(0, 40) : "") : "не было"}{ds.reason && <div className="text-xs text-amber-700 dark:text-amber-400">{ds.reason}</div>}</td>
                  <td className="muted hidden text-xs lg:table-cell">{c.manager?.name ?? "—"}</td>
                  <td className="hidden sm:table-cell">{promise ? <Badge tone={brokenPromise ? "red" : "amber"}>{formatDate(promise.promiseDate)}{promise.promiseAmount ? " · " + (promise.promiseAmount / 100).toLocaleString("ru-RU") + " ₽" : ""}</Badge> : "—"}</td>
                  <td className="no-print whitespace-nowrap text-right">
                    <form action={remindNow.bind(null, c.id)} className="inline"><SubmitButton className="btn-sec btn-sm">WhatsApp</SubmitButton></form>{" "}
                    <Link href={"/contracts/" + c.id + "#work"} className="btn-sec btn-sm">Записать</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
        {tab === "overdue" && (
          <form className="no-print mt-3 flex flex-wrap items-center gap-2 text-sm"><input type="hidden" name="tab" value="overdue" /><span className="muted">Просрочка от</span><input name="min" type="number" min={0} defaultValue={minDays} className="input w-24" /><span className="muted">дней</span><button className="btn-sec btn-sm">Фильтр</button></form>
        )}
      </Card>
    </div>
  );
}
