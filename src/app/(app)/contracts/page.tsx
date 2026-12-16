import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canManageContracts } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Badge, Progress } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { todayDate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Договоры" };

export default async function ContractsPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const status = sp.status ?? "ACTIVE";
  const q = (sp.q ?? "").trim();
  const where: Prisma.ContractWhereInput = {
    ...contractScope(u),
    ...(status === "ALL" || status === "OVERDUE" ? {} : { status: status as "ACTIVE" | "CLOSED" | "CANCELLED" }),
    ...(status === "OVERDUE" ? { status: "ACTIVE" } : {}),
    ...(q ? { OR: [{ productName: { contains: q, mode: "insensitive" } }, { client: { fullName: { contains: q, mode: "insensitive" } } }, ...(/^\d+$/.test(q) ? [{ number: parseInt(q, 10) }] : [])] } : {}),
  };
  const list = await prisma.contract.findMany({ where, include: { client: true, schedule: true, payments: true }, orderBy: { number: "desc" }, take: 300 });
  const today = todayDate();
  let rows = list.map((c) => ({ c, s: contractState(c, today) }));
  if (status === "OVERDUE") rows = rows.filter((r) => r.s.overdueAmount > 0);
  const tabs = [["ACTIVE", "Действующие"], ["OVERDUE", "С просрочкой"], ["CLOSED", "Закрытые"], ["CANCELLED", "Отменённые"], ["ALL", "Все"]];
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Договоры" subtitle={rows.length + " в списке"} actions={canManageContracts(u) && <Link href="/contracts/new" className="btn">+ Договор</Link>} />
      <div className="no-print mb-3 flex gap-1 overflow-x-auto">
        {tabs.map(([k, l]) => (
          <Link key={k} href={"/contracts?status=" + k + (q ? "&q=" + encodeURIComponent(q) : "")} className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm transition " + (status === k ? "bg-brand-700 text-white shadow-sm" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l}</Link>
        ))}
      </div>
      <Card>
        <form className="mb-3 flex gap-2">
          <input type="hidden" name="status" value={status} />
          <input name="q" defaultValue={q} placeholder="№, клиент или товар" className="input" />
          <button className="btn-sec">Найти</button>
        </form>
        {rows.length === 0 ? <Empty>Договоров нет</Empty> : (
          <Table>
            <thead><tr><th>№</th><th>Клиент</th><th className="hidden md:table-cell">Товар</th><th>Оплачено</th><th>Остаток</th><th className="hidden sm:table-cell">След. платёж</th><th>Статус</th></tr></thead>
            <tbody>
              {rows.map(({ c, s }) => (
                <tr key={c.id}>
                  <td><Link href={"/contracts/" + c.id} className="link font-medium">{u.org.contractPrefix}{c.number}</Link></td>
                  <td><Link href={"/contracts/" + c.id}>{c.client.fullName}</Link></td>
                  <td className="muted hidden md:table-cell">{c.productName}</td>
                  <td className="min-w-28"><Money v={s.collected} /><Progress value={s.collected} max={c.total - c.payoffDiscount} /></td>
                  <td><Money v={s.remaining} /></td>
                  <td className="hidden whitespace-nowrap sm:table-cell">{s.nextDue ? <>{formatDate(s.nextDue.dueDate)} · <Money v={s.nextDue.amount} /></> : "—"}</td>
                  <td>{c.status === "ACTIVE" && s.overdueAmount > 0 ? <Badge tone="red">−{s.overdueDays} дн.</Badge> : <Badge tone={c.status === "ACTIVE" ? "green" : c.status === "CLOSED" ? "blue" : "slate"}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
