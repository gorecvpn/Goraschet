import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canManageContracts } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Badge, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { formatPhone } from "@/lib/normalize";
import { todayDate } from "@/lib/dates";
import { overdueInfo } from "@/lib/money";
import type { Prisma } from "@prisma/client";

export const metadata = { title: "Клиенты" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const q = (sp.q ?? "").trim();
  const tab = sp.tab ?? "all";
  const today = todayDate();
  const digits = q.replace(/\D/g, "");
  const where: Prisma.ClientWhereInput = {
    ...clientScope(u),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { passport: { contains: q, mode: "insensitive" } },
            ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [{ phone: { contains: q } }]),
          ],
        }
      : {}),
  };
  const clients = await prisma.client.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: 300,
    include: {
      manager: { select: { name: true } },
      contracts: {
        select: {
          status: true,
          schedule: { select: { dueDate: true, amount: true, paidAmount: true } },
        },
      },
    },
  });

  const enriched = clients.map((c) => {
    const activeContracts = c.contracts.filter((x) => x.status === "ACTIVE");
    let remaining = 0;
    let overdue = 0;
    for (const k of activeContracts) {
      const info = overdueInfo(k.schedule, today);
      remaining += info.remaining;
      overdue += info.overdueAmount;
    }
    return { c, activeCount: activeContracts.length, totalCount: c.contracts.length, remaining, overdue };
  });

  const counts = {
    all: enriched.length,
    active: enriched.filter((x) => x.activeCount > 0).length,
    overdue: enriched.filter((x) => x.overdue > 0).length,
    inactive: enriched.filter((x) => x.activeCount === 0).length,
  };

  const shown =
    tab === "active"
      ? enriched.filter((x) => x.activeCount > 0)
      : tab === "overdue"
        ? enriched.filter((x) => x.overdue > 0)
        : tab === "inactive"
          ? enriched.filter((x) => x.activeCount === 0)
          : enriched;

  const sumRemaining = shown.reduce((s, x) => s + x.remaining, 0);
  const sumOverdue = shown.reduce((s, x) => s + x.overdue, 0);

  const tabs = [
    ["all", "Все", counts.all],
    ["active", "Активные", counts.active],
    ["overdue", "С просрочкой", counts.overdue],
    ["inactive", "Без активных", counts.inactive],
  ] as const;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Клиенты"
        subtitle={shown.length + (clients.length === 300 ? "+" : "") + " в списке"}
        actions={canManageContracts(u) && <Link href="/clients/new" className="btn">+ Клиент</Link>}
      />
      <div className="no-print mb-3 flex flex-wrap gap-1.5">
        {tabs.map(([k, l, n]) => (
          <Link
            key={k}
            href={"/clients?tab=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " +
              (tab === k
                ? "bg-brand-700 text-white shadow-sm"
                : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")
            }
          >
            {l} <span className="ml-0.5 opacity-75">({n})</span>
          </Link>
        ))}
      </div>
      <Card>
        <form className="mb-3 flex gap-2">
          <input type="hidden" name="tab" value={tab} />
          <input name="q" defaultValue={q} placeholder="Поиск: ФИО, телефон или паспорт" className="input" />
          <button className="btn-sec">Найти</button>
        </form>
        {shown.length === 0 ? (
          <Empty>Клиентов не найдено</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>ФИО</th>
                <th>Телефон</th>
                <th className="hidden sm:table-cell">Менеджер</th>
                <th>Договоры</th>
                <th className="text-right">Остаток долга</th>
                <th className="hidden text-right md:table-cell">Просрочено</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ c, activeCount, totalCount, remaining, overdue }) => (
                <tr key={c.id}>
                  <td>
                    <Link href={"/clients/" + c.id} className="font-medium link">
                      {c.fullName}
                    </Link>
                  </td>
                  <td className="whitespace-nowrap">{formatPhone(c.phone)}</td>
                  <td className="muted hidden sm:table-cell">{c.manager?.name ?? "—"}</td>
                  <td>{activeCount ? <Badge tone="green">{activeCount} актив.</Badge> : <Badge>{totalCount}</Badge>}</td>
                  <td className="text-right">
                    {remaining > 0 ? <Money v={remaining} className="font-medium" /> : <span className="muted">—</span>}
                  </td>
                  <td className="hidden text-right md:table-cell">
                    {overdue > 0 ? <Money v={overdue} className="font-semibold text-rose-600 dark:text-rose-400" /> : <span className="muted">—</span>}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#0f2d1e]/[0.1] bg-[#f4fbf7] font-semibold dark:border-emerald-400/15 dark:bg-emerald-950/35">
                <td colSpan={4}>Всего по выборке: {shown.length}</td>
                <td className="text-right"><Money v={sumRemaining} /></td>
                <td className="hidden text-right md:table-cell">
                  <Money v={sumOverdue} className={sumOverdue > 0 ? "text-rose-600 dark:text-rose-400" : ""} />
                </td>
              </tr>
            </tfoot>
          </Table>
        )}
      </Card>
    </div>
  );
}
