import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty, Money, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, toISODate, parseDate } from "@/lib/dates";
import Link from "next/link";
import { accrueMonth, addBonus, paySalary, deleteAccrual, approveAccruals, unapproveAccrual, payAllApproved } from "./actions";

export const metadata = { title: "Зарплата" };

export default async function SalaryPage({ searchParams }: { searchParams: Promise<{ month?: string; tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const month = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : toISODate(todayDate()).slice(0, 7);
  const period = parseDate(month + "-01");
  const [users, accruals, boxes] = await Promise.all([
    prisma.user.findMany({ where: { orgId: u.orgId, active: true }, orderBy: { name: "asc" } }),
    prisma.salaryAccrual.findMany({ where: { orgId: u.orgId, period }, include: { user: true }, orderBy: { createdAt: "asc" } }),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } }),
  ]);
  const total = accruals.reduce((s, a) => s + a.amount, 0);
  const paid = accruals.filter((a) => a.paidTxId).reduce((s, a) => s + a.amount, 0);
  const salaried = users.filter((x) => x.monthlySalary > 0);
  const st = (a: (typeof accruals)[number]) => (a.paidTxId ? "paid" : a.approvedAt ? "approved" : "draft");
  const tab = ["draft", "approved", "paid"].includes(sp.tab ?? "") ? sp.tab! : "all";
  const shown = tab === "all" ? accruals : accruals.filter((a) => st(a) === tab);
  const sumOf = (k: string) => accruals.filter((a) => st(a) === k).reduce((s, a) => s + a.amount, 0);
  const cnt = (k: string) => accruals.filter((a) => st(a) === k).length;
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Зарплата и табель" subtitle="Начисления и выплаты сотрудникам"
        actions={
          <>
            <form className="flex gap-2"><input type="month" name="month" defaultValue={month} className="input" /><button className="btn-sec">Показать</button></form>
            <Modal trigger="Премия / начисление" title="Начисление">
              <form action={addBonus} className="space-y-3">
                <input type="hidden" name="month" value={month} />
                <select name="userId" className="input">{users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                <select name="type" className="input"><option value="BONUS">Премия</option><option value="SALARY">Зарплата</option></select>
                <input name="amount" required inputMode="decimal" placeholder="Сумма, ₽" className="input" />
                <input name="note" placeholder="За что" className="input" />
                <SubmitButton>Начислить</SubmitButton>
              </form>
            </Modal>
          </>
        } />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Начислено" value={<Money v={total} />} />
        <Stat label="Черновики" value={<Money v={sumOf("draft")} />} hint="ждут вашего утверждения" />
        <Stat label="Утверждено к выплате" value={<Money v={sumOf("approved")} />} tone={sumOf("approved") ? "warn" : "default"} />
        <Stat label="Выплачено" value={<Money v={paid} />} tone="good" />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title={"Табель за " + month} className="lg:col-span-1">
          {salaried.length === 0 ? <Empty>Укажите оклады в разделе «Сотрудники»</Empty> : (
            <form action={accrueMonth} className="space-y-3">
              <input type="hidden" name="month" value={month} />
              <label className="block"><span className="label">Рабочих дней в месяце (пусто — полный оклад)</span><input name="workDays" type="number" min={0} className="input" /></label>
              {salaried.map((x) => (
                <label key={x.id} className="flex items-center justify-between gap-2 text-sm"><span>{x.name} · <Money v={x.monthlySalary} /></span><input name={"days_" + x.id} type="number" min={0} placeholder="дней" className="input w-20" /></label>
              ))}
              <SubmitButton>Начислить оклады</SubmitButton>
            </form>
          )}
        </Card>
        <Card title="Начисления" className="lg:col-span-2" actions={
          <span className="flex flex-wrap gap-2">
            {cnt("draft") > 0 && <form action={approveAccruals.bind(null, null)}><input type="hidden" name="month" value={month} /><SubmitButton className="btn-sec btn-sm">Утвердить все ({cnt("draft")})</SubmitButton></form>}
            {cnt("approved") > 0 && boxes.length > 0 && (
              <Modal trigger={"Выплатить утверждённые (" + cnt("approved") + ")"} title="Выплатить все утверждённые" triggerClass="btn btn-sm">
                <form action={payAllApproved} className="space-y-3">
                  <input type="hidden" name="month" value={month} />
                  <select name="cashboxId" className="input">{boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                  <input name="date" type="date" required defaultValue={toISODate(todayDate())} className="input" />
                  <SubmitButton>Выплатить <Money v={sumOf("approved")} /></SubmitButton>
                </form>
              </Modal>
            )}
          </span>
        }>
          <div className="mb-2 flex gap-1 overflow-x-auto text-sm">
            {[["all", "Все", accruals.length], ["draft", "Черновики", cnt("draft")], ["approved", "Утверждённые", cnt("approved")], ["paid", "Выплаченные", cnt("paid")]].map(([k, l, n]) => <Link key={k as string} href={"/salary?month=" + month + "&tab=" + k} className={"whitespace-nowrap rounded-xl px-3 py-1 " + (tab === k ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l} <span className="opacity-70">{n}</span></Link>)}
          </div>
          {shown.length === 0 ? <Empty>Начислений нет</Empty> : (
            <Table>
              <thead><tr><th>Сотрудник</th><th>Вид</th><th>Дни</th><th>Сумма</th><th>Статус</th><th></th></tr></thead>
              <tbody>{shown.map((a) => (
                <tr key={a.id}>
                  <td>{a.user.name}{a.note && <div className="muted text-xs">{a.note}</div>}</td>
                  <td>{a.type === "BONUS" ? "Премия" : "Зарплата"}</td>
                  <td>{a.daysWorked ?? "—"}</td>
                  <td><Money v={a.amount} /></td>
                  <td>{a.paidTxId ? <Badge tone="green">выплачено</Badge> : a.approvedAt ? <Badge tone="amber">утверждено</Badge> : <Badge>черновик</Badge>}</td>
                  <td className="whitespace-nowrap text-right">
                    {!a.paidTxId && !a.approvedAt && (
                      <>
                        <form action={approveAccruals.bind(null, a.id)} className="inline"><input type="hidden" name="month" value={month} /><SubmitButton className="btn-sec btn-sm">Утвердить</SubmitButton></form>{" "}
                        <form action={deleteAccrual.bind(null, a.id, month)} className="inline"><SubmitButton className="btn-sec btn-sm" confirm="Удалить начисление?">✕</SubmitButton></form>
                      </>
                    )}
                    {!a.paidTxId && a.approvedAt && (
                      <>
                        <form action={unapproveAccrual.bind(null, a.id, month)} className="inline"><SubmitButton className="btn-sec btn-sm">В черновик</SubmitButton></form>{" "}
                        <Modal trigger="Выплатить" title={"Выплата: " + a.user.name} triggerClass="btn btn-sm">
                          <form action={paySalary.bind(null, a.id)} className="space-y-3">
                            <input type="hidden" name="month" value={month} />
                            <select name="cashboxId" className="input">{boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                            <input name="date" type="date" required defaultValue={toISODate(todayDate())} className="input" />
                            <SubmitButton>Выплатить <Money v={a.amount} /></SubmitButton>
                          </form>
                        </Modal>
                      </>
                    )}
                  </td>
                </tr>
              ))}</tbody>
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}
