import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Money, Table, Empty, Stat, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { suppliersWithDebt } from "@/lib/suppliers";
import { formatPhone } from "@/lib/normalize";
import { formatDate, todayDate, toISODate } from "@/lib/dates";
import { saveSupplier, paySupplier } from "./actions";

export const metadata = { title: "Поставщики" };

export default async function SuppliersPage({ searchParams }: { searchParams: Promise<{ tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const archive = sp.tab === "archive";
  const [{ rows, contracts, txs }, boxes] = await Promise.all([suppliersWithDebt(u.orgId), prisma.cashbox.findMany({ where: { orgId: u.orgId, archived: false } })]);
  const shown = rows.filter((r) => r.s.archived === archive).sort((a, b) => b.debt - a.debt);
  const totalDebt = rows.reduce((a, r) => a + Math.max(0, r.debt), 0);
  const today = toISODate(todayDate());
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Поставщики"
        subtitle="Товар можно брать у поставщика с отсрочкой: закупка по договору без списания из кассы записывается как долг, оплаты его гасят"
        actions={
          <Modal trigger="+ Поставщик" title="Новый поставщик">
            <form action={saveSupplier.bind(null, null)} className="space-y-3">
              <input name="name" required placeholder="Название или имя" className="input" />
              <input name="phone" placeholder="Телефон" className="input" />
              <textarea name="notes" placeholder="Условия отсрочки, заметки" className="input" />
              <SubmitButton>Добавить</SubmitButton>
            </form>
          </Modal>
        }
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="Долг поставщикам" value={<Money v={totalDebt} />} tone={totalDebt ? "warn" : "default"} />
        <Stat label="Закуплено всего" value={<Money v={rows.reduce((a, r) => a + r.purchased, 0)} />} />
        <Stat label="Оплачено всего" value={<Money v={rows.reduce((a, r) => a + r.paid, 0)} />} />
      </div>
      <div className="no-print mb-3 flex gap-1">
        {[["", "Работаем"], ["archive", "Архив"]].map(([k, l]) => <Link key={k} href={"/suppliers" + (k ? "?tab=" + k : "")} className={"rounded-xl px-3 py-1.5 text-sm " + ((k === "archive") === archive ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l}</Link>)}
      </div>
      <Card>
        {shown.length === 0 ? <Empty>Поставщиков нет — добавьте, и выбирайте его в договоре</Empty> : (
          <Table>
            <thead><tr><th>Поставщик</th><th>Закуплено</th><th>Оплачено</th><th>Долг</th><th className="no-print"></th></tr></thead>
            <tbody>
              {shown.map(({ s, purchased, paid, debt }) => {
                const ops = [
                  ...contracts.filter((c) => c.supplierId === s.id && c.status !== "CANCELLED").map((c) => ({ id: c.id, date: c.startDate, text: u.org.contractPrefix + c.number + " · " + c.productName, amount: c.purchasePrice, href: "/contracts/" + c.id })),
                  ...txs.filter((t) => t.supplierId === s.id).map((t) => ({ id: t.id, date: t.date, text: t.type === "PURCHASE" ? "закупка из кассы" : "оплата", amount: t.amount, href: null as string | null })),
                ].sort((a, b) => b.date.getTime() - a.date.getTime()).slice(0, 30);
                return (
                  <tr key={s.id}>
                    <td>
                      <details><summary className="cursor-pointer font-medium">{s.name}</summary>
                        <ul className="mt-2 space-y-1 text-xs">{ops.length === 0 ? <li className="muted">Операций нет</li> : ops.map((o) => <li key={o.id} className="flex justify-between gap-3"><span className="muted">{formatDate(o.date)} · {o.href ? <Link className="link" href={o.href}>{o.text}</Link> : o.text}</span><Money v={o.amount} /></li>)}</ul>
                      </details>
                      <div className="muted text-xs">{s.phone ? formatPhone(s.phone) : ""}{s.notes ? " · " + s.notes : ""}</div>
                    </td>
                    <td><Money v={purchased} /></td>
                    <td><Money v={paid} /></td>
                    <td>{debt > 0 ? <Badge tone="amber"><Money v={debt} /></Badge> : debt < 0 ? <Badge tone="blue">аванс <Money v={-debt} /></Badge> : "—"}</td>
                    <td className="no-print whitespace-nowrap text-right">
                      <Modal trigger="Оплатить" title={"Оплата: " + s.name} triggerClass="btn-sec btn-sm">
                        <form action={paySupplier.bind(null, s.id)} className="space-y-3">
                          <input name="amount" required inputMode="decimal" defaultValue={debt > 0 ? String(debt / 100) : ""} placeholder="Сумма, ₽" className="input" />
                          <select name="cashboxId" className="input">{boxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                          <input name="date" type="date" required defaultValue={today} className="input" />
                          <input name="note" placeholder="Комментарий" className="input" />
                          <SubmitButton>Записать оплату</SubmitButton>
                        </form>
                      </Modal>{" "}
                      <Modal trigger="✎" title="Поставщик" triggerClass="btn-sec btn-sm">
                        <form action={saveSupplier.bind(null, s.id)} className="space-y-3">
                          <input name="name" required defaultValue={s.name} className="input" />
                          <input name="phone" defaultValue={s.phone ?? ""} className="input" />
                          <textarea name="notes" defaultValue={s.notes ?? ""} className="input" />
                          <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="archived" defaultChecked={s.archived} /> В архиве</label>
                          <SubmitButton>Сохранить</SubmitButton>
                        </form>
                      </Modal>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
