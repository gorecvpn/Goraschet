import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope } from "@/lib/access";
import { PageHeader, Card, Money, Table, Empty, Stat } from "@/components/ui";
import { formatDate, startOfMonth, parseDate, toISODate, todayDate } from "@/lib/dates";
import { CASH_TX_LABEL } from "@/lib/cash";

export const metadata = { title: "Движение денег" };

export default async function JournalPage({
  searchParams,
}: {
  searchParams: Promise<{ cashbox?: string; kind?: string; from?: string; to?: string }>;
}) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER"]);
  const today = todayDate();
  const safe = (s: string | undefined, d: Date) => {
    try {
      return s ? parseDate(s) : d;
    } catch {
      return d;
    }
  };
  const from = safe(sp.from, startOfMonth(today));
  const to = safe(sp.to, today);
  const kind = sp.kind === "in" || sp.kind === "out" ? sp.kind : "all";

  const cashboxes = await prisma.cashbox.findMany({
    where: cashboxScope(u),
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
  const allowedIds = cashboxes.map((b) => b.id);
  const selectedCashbox = sp.cashbox && allowedIds.includes(sp.cashbox) ? sp.cashbox : "all";
  const cashboxFilter = selectedCashbox === "all" ? { in: allowedIds } : selectedCashbox;

  const [beforeAgg, rawTxs] = await Promise.all([
    prisma.cashTransaction.aggregate({
      where: { orgId: u.orgId, cashboxId: cashboxFilter, date: { lt: from } },
      _sum: { amount: true },
    }),
    prisma.cashTransaction.findMany({
      where: { orgId: u.orgId, cashboxId: cashboxFilter, date: { gte: from, lte: to } },
      include: { cashbox: { select: { id: true, name: true } }, user: { select: { name: true } } },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
      take: 1000,
    }),
  ]);

  const opening = beforeAgg._sum.amount ?? 0;
  let running = opening;
  const withBalance = rawTxs.map((t) => {
    running += t.amount;
    return { ...t, balance: running };
  });

  const rows = withBalance
    .filter((t) => (kind === "in" ? t.amount > 0 : kind === "out" ? t.amount < 0 : true))
    .reverse();

  const inflow = rawTxs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const outflow = rawTxs.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);

  const qBase = (overrides: { cashbox?: string; kind?: string }) => {
    const p = new URLSearchParams();
    p.set("from", toISODate(from));
    p.set("to", toISODate(to));
    const cb = overrides.cashbox ?? selectedCashbox;
    const kd = overrides.kind ?? kind;
    if (cb !== "all") p.set("cashbox", cb);
    if (kd !== "all") p.set("kind", kd);
    return "/journal?" + p.toString();
  };

  return (
    <div>
      <PageHeader
        title="Движение денег"
        subtitle={formatDate(from) + " — " + formatDate(to)}
        actions={<Link href="/cashboxes" className="btn-sec">Кассы</Link>}
      />

      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="На начало" value={<Money v={opening} />} />
        <Stat label="Приходы" value={<Money v={inflow} />} tone="good" />
        <Stat label="Расходы" value={<Money v={-outflow} />} tone="bad" />
        <Stat label="Остаток" value={<Money v={running} />} />
      </div>

      <Card>
        <form className="mb-3 grid gap-2 sm:grid-cols-4">
          <input type="hidden" name="cashbox" value={selectedCashbox} />
          <input type="hidden" name="kind" value={kind} />
          <input type="date" name="from" defaultValue={toISODate(from)} className="input" />
          <input type="date" name="to" defaultValue={toISODate(to)} className="input" />
          <button className="btn-sec sm:col-span-2">Показать период</button>
        </form>

        <div className="mb-3 flex flex-wrap gap-1.5">
          <Link
            href={qBase({ cashbox: "all" })}
            className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " + (selectedCashbox === "all" ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}
          >
            Все кассы
          </Link>
          {cashboxes.map((b) => (
            <Link
              key={b.id}
              href={qBase({ cashbox: b.id })}
              className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " + (selectedCashbox === b.id ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}
            >
              {b.name}
            </Link>
          ))}
          <span className="mx-1 self-center text-slate-300 dark:text-slate-700">|</span>
          {([["all", "Все"], ["in", "Приходы"], ["out", "Расходы"]] as const).map(([k, l]) => (
            <Link
              key={k}
              href={qBase({ kind: k })}
              className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " + (kind === k ? "bg-emerald-600/15 text-emerald-800 dark:bg-emerald-400/20 dark:text-emerald-200" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}
            >
              {l}
            </Link>
          ))}
        </div>

        {rows.length === 0 ? (
          <Empty>Операций за выбранный период нет</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Касса</th>
                <th>Операция</th>
                <th className="text-right">Сумма</th>
                <th className="text-right">Остаток</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((t) => (
                <tr key={t.id}>
                  <td className="whitespace-nowrap">{formatDate(t.date)}</td>
                  <td className="whitespace-nowrap text-xs">
                    <Link href={"/cashboxes/" + t.cashbox.id} className="link">{t.cashbox.name}</Link>
                  </td>
                  <td>
                    {CASH_TX_LABEL[t.type]}
                    {t.category ? " · " + t.category : ""}
                    {t.note ? <div className="muted text-xs">{t.note}</div> : null}
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <Money
                      v={t.amount}
                      className={"font-semibold " + (t.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}
                    />
                  </td>
                  <td className="text-right whitespace-nowrap">
                    <Money v={t.balance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
