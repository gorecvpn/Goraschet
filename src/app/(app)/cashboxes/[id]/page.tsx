import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope } from "@/lib/access";
import { PageHeader, Card, Money, Table, Empty, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, toISODate, formatDate, startOfMonth, parseDate } from "@/lib/dates";
import { CASH_TX_LABEL } from "@/lib/cash";
import { updateCashbox, deleteCashTx } from "../actions";

export default async function CashboxPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string; from?: string; to?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const b = await prisma.cashbox.findFirst({ where: { id, ...cashboxScope(u) } });
  if (!b) notFound();
  const today = todayDate();
  const safe = (s: string | undefined, d: Date) => { try { return s ? parseDate(s) : d; } catch { return d; } };
  const from = safe(sp.from, startOfMonth(today));
  const to = safe(sp.to, today);
  const [txs, before, users] = await Promise.all([
    prisma.cashTransaction.findMany({ where: { cashboxId: b.id, date: { gte: from, lte: to } }, include: { user: true }, orderBy: [{ date: "desc" }, { createdAt: "desc" }] }),
    prisma.cashTransaction.aggregate({ where: { cashboxId: b.id, date: { lt: from } }, _sum: { amount: true } }),
    u.role === "OWNER" ? prisma.user.findMany({ where: { orgId: u.orgId, active: true } }) : [],
  ]);
  const opening = before._sum.amount ?? 0;
  const inc = txs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const out = txs.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title={b.name}
        subtitle={formatDate(from) + " — " + formatDate(to)}
        actions={u.role === "OWNER" && (
          <Modal trigger="Настроить" title="Касса" triggerClass="btn-sec">
            <form action={updateCashbox.bind(null, b.id)} className="space-y-3">
              <input name="name" defaultValue={b.name} required className="input" />
              <select name="responsibleUserId" defaultValue={b.responsibleUserId ?? ""} className="input"><option value="">Ответственный — не назначен</option>{users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
              <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={b.archived} /> В архиве (скрыть)</label>
              <SubmitButton>Сохранить</SubmitButton>
            </form>
          </Modal>
        )}
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="На начало" value={<Money v={opening} />} />
        <Stat label="Приход" value={<Money v={inc} />} tone="good" />
        <Stat label="Расход" value={<Money v={-out} />} tone="bad" />
        <Stat label="На конец" value={<Money v={opening + inc + out} />} />
      </div>
      <Card>
        <form className="mb-3 grid grid-cols-3 gap-2">
          <input type="date" name="from" defaultValue={toISODate(from)} className="input" />
          <input type="date" name="to" defaultValue={toISODate(to)} className="input" />
          <button className="btn-sec">Показать</button>
        </form>
        {txs.length === 0 ? <Empty>Операций нет</Empty> : (
          <Table>
            <thead><tr><th>Дата</th><th>Операция</th><th className="text-right">Сумма</th><th className="hidden md:table-cell">Кто</th><th></th></tr></thead>
            <tbody>
              {txs.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap">{formatDate(t.date)}</td>
                  <td>{CASH_TX_LABEL[t.type]}{t.category ? " · " + t.category : ""}<div className="muted text-xs">{t.note}</div></td>
                  <td className="text-right"><Money v={t.amount} className={t.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400"} /></td>
                  <td className="muted hidden md:table-cell">{t.user?.name ?? "—"}</td>
                  <td className="text-right">{u.role === "OWNER" && !t.paymentId && t.type !== "INVESTOR_IN" && t.type !== "INVESTOR_OUT" && <form action={deleteCashTx.bind(null, t.id, "/cashboxes/" + b.id)}><SubmitButton className="btn-sec btn-sm" confirm="Удалить операцию?">✕</SubmitButton></form>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
