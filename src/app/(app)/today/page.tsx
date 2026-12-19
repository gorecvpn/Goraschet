import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { cashboxScope, contractScope, canTakePayments } from "@/lib/access";
import { PageHeader, Card, Badge, Money, Empty, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate, formatDateTime, todayDate } from "@/lib/dates";
import { CASH_TX_LABEL } from "@/lib/cash";
import { quickAcceptTodayPayment } from "./actions";

export const metadata = { title: "Входящие" };

export default async function TodayPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; cashbox?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const canPay = canTakePayments(u);

  const [contracts, cashboxes, apps, recentTxs] = await Promise.all([
    prisma.contract.findMany({
      where: { ...contractScope(u), status: "ACTIVE" },
      include: {
        client: { select: { id: true, fullName: true, phone: true } },
        schedule: { orderBy: { dueDate: "asc" } },
      },
    }),
    canPay
      ? prisma.cashbox.findMany({ where: cashboxScope(u), orderBy: { createdAt: "asc" }, select: { id: true, name: true } })
      : [],
    u.role === "OWNER" || u.role === "MANAGER"
      ? prisma.application.findMany({
          where: { orgId: u.orgId, status: { in: ["NEW", "IN_REVIEW"] } },
          orderBy: { createdAt: "desc" },
          take: 10,
        })
      : [],
    u.role === "OWNER" || u.role === "MANAGER"
      ? prisma.cashTransaction.findMany({
          where: { orgId: u.orgId },
          include: { cashbox: { select: { name: true } } },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 10,
        })
      : [],
  ]);

  const dueItems = contracts
    .flatMap((c) =>
      c.schedule
        .filter((it) => it.amount - it.paidAmount > 0 && it.dueDate <= today)
        .map((it) => ({
          id: it.id,
          contractId: c.id,
          number: u.org.contractPrefix + c.number,
          clientId: c.client.id,
          clientName: c.client.fullName,
          dueDate: it.dueDate,
          left: it.amount - it.paidAmount,
          late: it.dueDate < today,
        })),
    )
    .sort((a, b) => a.dueDate.getTime() - b.dueDate.getTime());

  const totalDue = dueItems.reduce((s, d) => s + d.left, 0);
  const selectedCashboxId = cashboxes.find((b) => b.id === sp.cashbox)?.id ?? cashboxes[0]?.id ?? "";

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Входящие"
        subtitle={"На " + formatDate(today)}
        actions={canPay && <Link href="/payments/new" className="btn">+ Принять оплату</Link>}
      />

      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Stat label="К приёму сейчас" value={<Money v={totalDue} />} hint={dueItems.length + " платежей"} tone={dueItems.length ? "bad" : "good"} />
        <Stat label="Новых заявок" value={apps.length} hint="с витрины и вручную" href={u.role === "OWNER" || u.role === "MANAGER" ? "/applications" : undefined} />
        <Stat label="Последние операции" value={recentTxs.length} hint="в журнале касс" href={u.role === "OWNER" || u.role === "MANAGER" ? "/journal" : undefined} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.25fr_0.75fr]">
        <div className="space-y-4">
          <Card
            title="Нужно принять"
            actions={<Badge tone={dueItems.length ? "red" : "green"}>{dueItems.length}</Badge>}
          >
            {canPay && cashboxes.length > 1 && dueItems.length > 0 && (
              <form className="mb-3 flex flex-wrap items-center gap-2 text-sm">
                <span className="muted">Касса для быстрого приёма:</span>
                <select name="cashbox" defaultValue={selectedCashboxId} className="input w-auto">
                  {cashboxes.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
                <button className="btn-sec btn-sm">Выбрать</button>
              </form>
            )}
            {dueItems.length === 0 ? (
              <Empty>На сегодня график закрыт.</Empty>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                {dueItems.map((row) => (
                  <li key={row.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <Link href={"/clients/" + row.clientId} className="link font-medium">{row.clientName}</Link>
                      <div className="muted text-xs">
                        <Link href={"/contracts/" + row.contractId} className="hover:underline">{row.number}</Link>
                        {" · "}
                        {formatDate(row.dueDate)}
                        {" · "}
                        {row.late ? <span className="text-rose-600 dark:text-rose-400">просрочен</span> : "сегодня"}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <Money v={row.left} className="font-semibold" />
                      {canPay && selectedCashboxId ? (
                        <form action={quickAcceptTodayPayment}>
                          <input type="hidden" name="contractId" value={row.contractId} />
                          <input type="hidden" name="cashboxId" value={selectedCashboxId} />
                          <input type="hidden" name="amount" value={row.left} />
                          <SubmitButton className="btn btn-sm">Принять</SubmitButton>
                        </form>
                      ) : (
                        <Link href={"/contracts/" + row.contractId} className="btn-sec btn-sm">Открыть</Link>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {(u.role === "OWNER" || u.role === "MANAGER") && (
            <Card
              title="Заявки в работе"
              actions={<Link href="/applications" className="link text-sm">Все заявки</Link>}
            >
              {apps.length === 0 ? (
                <Empty>Новых заявок нет.</Empty>
              ) : (
                <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                  {apps.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                      <div className="min-w-0">
                        <Link href={"/applications/" + a.id} className="link block truncate font-medium">{a.fullName}</Link>
                        <div className="muted truncate text-xs">{a.productName} · {a.phone}</div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        {a.score != null && (
                          <Badge tone={a.score >= 70 ? "green" : a.score >= 40 ? "amber" : "red"}>{a.score}</Badge>
                        )}
                        <Money v={a.price} className="text-sm font-semibold" />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        {(u.role === "OWNER" || u.role === "MANAGER") && (
          <Card
            title="Последние операции"
            actions={<Link href="/journal" className="link text-sm">Весь журнал</Link>}
          >
            {recentTxs.length === 0 ? (
              <Empty>Операций пока нет.</Empty>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                {recentTxs.map((t) => (
                  <li key={t.id} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium">{t.note || CASH_TX_LABEL[t.type]}</div>
                      <div className="muted text-xs">{t.cashbox.name} · {formatDateTime(t.createdAt)}</div>
                    </div>
                    <Money
                      v={t.amount}
                      className={"shrink-0 text-sm font-semibold " + (t.amount < 0 ? "text-rose-600 dark:text-rose-400" : "text-emerald-600 dark:text-emerald-400")}
                    />
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
