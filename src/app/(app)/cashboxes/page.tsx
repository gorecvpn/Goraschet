import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope } from "@/lib/access";
import { PageHeader, Card, Money, Table, Empty, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, toISODate, formatDate, startOfMonth } from "@/lib/dates";
import { CASH_TX_LABEL } from "@/lib/cash";
import { createCashbox, addExpense, addDepositWithdrawal, transfer, saveCategories } from "./actions";

export const metadata = { title: "Кассы" };

export default async function CashboxesPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = toISODate(todayDate());
  const owner = u.role === "OWNER";
  const [boxes, allBoxes, cats, users] = await Promise.all([
    prisma.cashbox.findMany({ where: cashboxScope(u), include: { responsible: true }, orderBy: { createdAt: "asc" } }),
    prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false }, select: { id: true, name: true } }),
    prisma.expenseCategory.findMany({ where: { orgId: u.orgId }, orderBy: { name: "asc" } }),
    owner ? prisma.user.findMany({ where: { orgId: u.orgId, active: true } }) : [],
  ]);
  const ids = boxes.map((b) => b.id);
  const sums = await prisma.cashTransaction.groupBy({ by: ["cashboxId"], where: { cashboxId: { in: ids } }, _sum: { amount: true } });
  const bal = new Map(sums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));
  const total = [...bal.values()].reduce((a, b) => a + b, 0);
  const recent = await prisma.cashTransaction.findMany({ where: { cashboxId: { in: ids }, date: { gte: startOfMonth(todayDate()) } }, include: { cashbox: true, user: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }], take: 30 });
  const boxOpts = boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Кассы"
        subtitle={<>Всего: <Money v={total} className="font-semibold" /></>}
        actions={
          <>
            <Modal trigger="− Расход" title="Расход" triggerClass="btn-sec">
              <form action={addExpense} className="space-y-3">
                <select name="cashboxId" className="input">{boxOpts}</select>
                <input name="amount" inputMode="decimal" required placeholder="Сумма, ₽" className="input" />
                <select name="category" className="input"><option value="">Без категории</option>{cats.map((c) => <option key={c.id}>{c.name}</option>)}</select>
                <input name="date" type="date" required defaultValue={today} className="input" />
                <input name="note" placeholder="Комментарий" className="input" />
                <SubmitButton>Записать расход</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="⇄ Перевод" title="Перевод между кассами" triggerClass="btn-sec">
              <form action={transfer} className="space-y-3">
                <label className="block"><span className="label">Откуда</span><select name="fromId" className="input">{boxOpts}</select></label>
                <label className="block"><span className="label">Куда</span><select name="toId" className="input">{allBoxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
                <input name="amount" inputMode="decimal" required placeholder="Сумма, ₽" className="input" />
                <input name="date" type="date" required defaultValue={today} className="input" />
                <input name="note" placeholder="Комментарий" className="input" />
                <SubmitButton>Перевести</SubmitButton>
              </form>
            </Modal>
            {owner && (
              <Modal trigger="Внесение / изъятие" title="Внесение или изъятие" triggerClass="btn-sec">
                <form action={addDepositWithdrawal} className="space-y-3">
                  <select name="kind" className="input"><option value="DEPOSIT">Внесение (свои деньги в оборот)</option><option value="WITHDRAWAL">Изъятие (забрать прибыль)</option><option value="CORRECTION">Корректировка остатка</option></select>
                  <select name="sign" className="input"><option value="+">Для корректировки: увеличить</option><option value="-">Для корректировки: уменьшить</option></select>
                  <select name="cashboxId" className="input">{boxOpts}</select>
                  <input name="amount" inputMode="decimal" required placeholder="Сумма, ₽" className="input" />
                  <input name="date" type="date" required defaultValue={today} className="input" />
                  <input name="note" placeholder="Комментарий" className="input" />
                  <SubmitButton>Записать</SubmitButton>
                </form>
              </Modal>
            )}
            {owner && (
              <Modal trigger="+ Касса" title="Новая касса">
                <form action={createCashbox} className="space-y-3">
                  <input name="name" required placeholder="Название (например, «Карта Сбер»)" className="input" />
                  <select name="responsibleUserId" className="input"><option value="">Ответственный — не назначен</option>{users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
                  <SubmitButton>Создать</SubmitButton>
                </form>
              </Modal>
            )}
          </>
        }
      />
      <div className="stagger grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {boxes.map((b) => (
          <Link key={b.id} href={"/cashboxes/" + b.id} className="card card-hover block">
            <div className="flex items-center justify-between"><span className="font-medium">{b.name}</span>{b.responsible && <Badge>{b.responsible.name}</Badge>}</div>
            <Money v={bal.get(b.id) ?? 0} className="mt-2 block text-2xl font-semibold tracking-tight" />
          </Link>
        ))}
        {boxes.length === 0 && <Empty>Нет доступных касс</Empty>}
      </div>
      <Card title="Операции за месяц" className="mt-4">
        {recent.length === 0 ? <Empty>Операций нет</Empty> : (
          <Table>
            <thead><tr><th>Дата</th><th>Касса</th><th>Операция</th><th className="text-right">Сумма</th><th className="hidden md:table-cell">Кто</th></tr></thead>
            <tbody>
              {recent.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap">{formatDate(t.date)}</td>
                  <td>{t.cashbox.name}</td>
                  <td>{CASH_TX_LABEL[t.type]}{t.category ? " · " + t.category : ""}<div className="muted text-xs">{t.note}</div></td>
                  <td className="text-right"><Money v={t.amount} className={t.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"} /></td>
                  <td className="muted hidden md:table-cell">{t.user?.name ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {owner && (
        <Card title="Категории расходов" className="mt-4">
          <form action={saveCategories} className="space-y-2">
            <textarea name="categories" rows={5} defaultValue={cats.map((c) => c.name).join("\n")} className="input" />
            <p className="muted text-xs">По одной в строке.</p>
            <SubmitButton className="btn-sec">Сохранить</SubmitButton>
          </form>
        </Card>
      )}
    </div>
  );
}
