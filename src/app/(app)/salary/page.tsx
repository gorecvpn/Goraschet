import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty, Money, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, toISODate, parseDate } from "@/lib/dates";
import { accrueMonth, addBonus, paySalary, deleteAccrual } from "./actions";

export const metadata = { title: "Зарплата" };

export default async function SalaryPage({ searchParams }: { searchParams: Promise<{ month?: string; ok?: string; err?: string }> }) {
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
      <div className="stagger mb-4 grid grid-cols-3 gap-3">
        <Stat label="Начислено" value={<Money v={total} />} />
        <Stat label="Выплачено" value={<Money v={paid} />} tone="good" />
        <Stat label="К выплате" value={<Money v={total - paid} />} tone={total - paid ? "warn" : "default"} />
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
        <Card title="Начисления" className="lg:col-span-2">
          {accruals.length === 0 ? <Empty>За месяц начислений нет</Empty> : (
            <Table>
              <thead><tr><th>Сотрудник</th><th>Вид</th><th>Дни</th><th>Сумма</th><th>Статус</th><th></th></tr></thead>
              <tbody>{accruals.map((a) => (
                <tr key={a.id}>
                  <td>{a.user.name}{a.note && <div className="muted text-xs">{a.note}</div>}</td>
                  <td>{a.type === "BONUS" ? "Премия" : "Зарплата"}</td>
                  <td>{a.daysWorked ?? "—"}</td>
                  <td><Money v={a.amount} /></td>
                  <td>{a.paidTxId ? <Badge tone="green">выплачено</Badge> : <Badge tone="amber">к выплате</Badge>}</td>
                  <td className="whitespace-nowrap text-right">
                    {!a.paidTxId && (
                      <>
                        <Modal trigger="Выплатить" title={"Выплата: " + a.user.name} triggerClass="btn btn-sm">
                          <form action={paySalary.bind(null, a.id)} className="space-y-3">
                            <input type="hidden" name="month" value={month} />
                            <select name="cashboxId" className="input">{boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                            <input name="date" type="date" required defaultValue={toISODate(todayDate())} className="input" />
                            <SubmitButton>Выплатить <Money v={a.amount} /></SubmitButton>
                          </form>
                        </Modal>{" "}
                        <form action={deleteAccrual.bind(null, a.id, month)} className="inline"><SubmitButton className="btn-sec btn-sm" confirm="Удалить начисление?">✕</SubmitButton></form>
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
