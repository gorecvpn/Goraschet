import Link from "next/link";
import { ListRowLink } from "@/components/lists/ListKit";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope } from "@/lib/access";
import { PageHeader, Card, Money, Empty } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { Avatar, ListCard, ListEmpty, ListFooter } from "@/components/lists/ListKit";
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
  const sums = await prisma.cashTransaction.groupBy({ by: ["cashboxId"], where: { orgId: u.orgId, cashboxId: { in: ids } }, _sum: { amount: true } });
  const bal = new Map(sums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));
  const total = [...bal.values()].reduce((a, b) => a + b, 0);
  const recent = await prisma.cashTransaction.findMany({
    where: { orgId: u.orgId, cashboxId: { in: ids }, date: { gte: startOfMonth(todayDate()) } },
    include: { cashbox: true, user: true },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    take: 30,
  });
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

      <ListCard>
        {boxes.length === 0 ? (
          <ListEmpty>Нет доступных касс</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {boxes.map((b) => {
              const amount = bal.get(b.id) ?? 0;
              return (
                <ListRowLink
                  key={b.id}
                  href={"/cashboxes/" + b.id}
                  className="flex items-center gap-3 px-4 py-3.5 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                >
                  <Avatar name={b.name} tone={amount < 0 ? "red" : "default"} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">{b.name}</div>
                    <div className="muted truncate text-xs">
                      {b.responsible ? "Ответственный: " + b.responsible.name : "Общая касса"}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <Money v={amount} className={"text-[15px] font-semibold " + (amount < 0 ? "text-rose-600 dark:text-rose-400" : "")} />
                  </div>
                  <span className="text-slate-300 dark:text-emerald-200/30" aria-hidden>›</span>
                </ListRowLink>
              );
            })}
          </div>
        )}
        <ListFooter left={"Касс: " + boxes.length} right={<Money v={total} />} />
      </ListCard>

      <Card title="Операции за месяц" className="mt-4" actions={<Link href="/journal" className="link text-sm">Весь журнал →</Link>}>
        {recent.length === 0 ? (
          <Empty>Операций нет</Empty>
        ) : (
          <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {recent.map((t) => {
              const plus = t.amount > 0;
              return (
                <li key={t.id} className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0">
                  <span
                    aria-hidden
                    className={
                      "flex size-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold " +
                      (plus
                        ? "bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300"
                        : "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300")
                    }
                  >
                    {plus ? "↓" : "↑"}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium text-[#0d2118] dark:text-white">
                      {CASH_TX_LABEL[t.type]}
                      {t.category ? " · " + t.category : ""}
                    </div>
                    <div className="muted truncate text-xs">
                      {formatDate(t.date)} · {t.cashbox.name}
                      {t.note ? " · " + t.note : ""}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className={"text-sm font-semibold " + (plus ? "text-[#148f47] dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
                      {plus ? "+" : ""}
                      <Money v={t.amount} />
                    </div>
                    {t.user?.name && <div className="muted text-xs">{t.user.name}</div>}
                  </div>
                </li>
              );
            })}
          </ul>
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
