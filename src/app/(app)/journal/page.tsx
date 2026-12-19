import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope } from "@/lib/access";
import { PageHeader, Money, Stat } from "@/components/ui";
import { JournalList, type JournalRow } from "@/components/lists/JournalList";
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
  const rows: JournalRow[] = rawTxs
    .map((t) => {
      running += t.amount;
      return {
        id: t.id,
        dateLabel: formatDate(t.date),
        cashboxId: t.cashbox.id,
        cashboxName: t.cashbox.name,
        typeLabel: CASH_TX_LABEL[t.type],
        category: t.category ?? "",
        note: t.note ?? "",
        actor: t.user?.name ?? "",
        amount: t.amount,
        balance: running,
      };
    })
    .reverse();

  const inflow = rawTxs.filter((t) => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const outflow = rawTxs.filter((t) => t.amount < 0).reduce((s, t) => s + t.amount, 0);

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

      <JournalList
        rows={rows}
        cashboxes={cashboxes}
        from={toISODate(from)}
        to={toISODate(to)}
        initialCashbox={selectedCashbox}
        initialKind={kind}
      />
    </div>
  );
}
