import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope, canTakePayments } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { PaymentsCalendar, type CalendarScheduleItem } from "@/components/PaymentsCalendar";
import { todayDate, startOfMonth, endOfMonth, parseDate, toISODate, formatDate } from "@/lib/dates";
import { PAYMENT_KIND_LABEL } from "@/lib/contracts";
import type { PaymentKind } from "@prisma/client";

export const metadata = { title: "Оплаты" };

export default async function PaymentsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; cashbox?: string; view?: string; month?: string; kind?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const view = sp.view === "calendar" ? "calendar" : "table";
  const kindFilter = sp.kind && ["REGULAR", "DOWN_PAYMENT", "EARLY_PAYOFF"].includes(sp.kind) ? (sp.kind as PaymentKind) : "ALL";
  const safe = (s: string | undefined, d: Date) => {
    try {
      return s ? parseDate(s) : d;
    } catch {
      return d;
    }
  };
  const from = safe(sp.from, startOfMonth(today));
  const to = safe(sp.to, today);
  const canPay = canTakePayments(u);

  const monthStr = /^\d{4}-\d{2}$/.test(sp.month ?? "") ? sp.month! : toISODate(today).slice(0, 7);
  const [calYear, calMonth] = monthStr.split("-").map((x) => parseInt(x, 10));
  const calFrom = parseDate(monthStr + "-01");
  const calTo = endOfMonth(calFrom);

  const cashboxes = await prisma.cashbox.findMany({ where: cashboxScope(u) });

  const [allList, scheduleForMonth] = await Promise.all([
    prisma.payment.findMany({
      where: {
        orgId: u.orgId,
        contract: { ...contractScope(u), status: { not: "CANCELLED" } },
        date: { gte: from, lte: to },
        ...(sp.cashbox ? { cashboxId: sp.cashbox } : {}),
        ...(u.role === "CASHIER" ? { cashboxId: { in: cashboxes.map((b) => b.id) } } : {}),
      },
      include: {
        contract: { include: { client: true, schedule: { select: { amount: true, paidAmount: true } } } },
        cashbox: true,
        user: true,
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 1000,
    }),
    view === "calendar"
      ? prisma.scheduleItem.findMany({
          where: {
            dueDate: { gte: calFrom, lte: calTo },
            contract: { ...contractScope(u), status: { not: "CANCELLED" } },
          },
          include: {
            contract: { include: { client: { select: { id: true, fullName: true } } } },
          },
          orderBy: [{ dueDate: "asc" }, { contract: { number: "asc" } }],
          take: 1500,
        })
      : Promise.resolve([]),
  ]);

  const counts = {
    ALL: allList.length,
    REGULAR: allList.filter((p) => p.kind === "REGULAR").length,
    DOWN_PAYMENT: allList.filter((p) => p.kind === "DOWN_PAYMENT").length,
    EARLY_PAYOFF: allList.filter((p) => p.kind === "EARLY_PAYOFF").length,
  };
  const list = kindFilter === "ALL" ? allList : allList.filter((p) => p.kind === kindFilter);
  const total = list.reduce((s, p) => s + p.amount, 0);

  // Суммы по уникальным договорам выборки (оплачено / остаток)
  const seenContracts = new Set<string>();
  let contractsTotalScheduled = 0;
  let contractsTotalRemaining = 0;
  for (const p of list) {
    if (seenContracts.has(p.contractId)) continue;
    seenContracts.add(p.contractId);
    for (const sc of p.contract.schedule) {
      contractsTotalScheduled += sc.amount;
      contractsTotalRemaining += Math.max(0, sc.amount - sc.paidAmount);
    }
  }

  const byBox = new Map<string, number>();
  for (const p of list) byBox.set(p.cashbox?.name ?? "Без кассы (перенос)", (byBox.get(p.cashbox?.name ?? "Без кассы (перенос)") ?? 0) + p.amount);

  const calItems: CalendarScheduleItem[] = scheduleForMonth.map((it) => ({
    id: it.id,
    dueDate: toISODate(it.dueDate),
    amount: it.amount,
    paidAmount: it.paidAmount,
    contractId: it.contractId,
    contractNumber: u.org.contractPrefix + it.contract.number,
    clientId: it.contract.client.id,
    clientName: it.contract.client.fullName,
    productName: it.contract.productName,
  }));

  const qBase =
    "?from=" +
    toISODate(from) +
    "&to=" +
    toISODate(to) +
    (sp.cashbox ? "&cashbox=" + encodeURIComponent(sp.cashbox) : "");
  const kindTabs = [
    ["ALL", "Все", counts.ALL],
    ["REGULAR", "Очередные", counts.REGULAR],
    ["DOWN_PAYMENT", "Первый взнос", counts.DOWN_PAYMENT],
    ["EARLY_PAYOFF", "Досрочные", counts.EARLY_PAYOFF],
  ] as const;

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Оплаты"
        subtitle={view === "calendar" ? "Календарь платежей по графику" : formatDate(from) + " — " + formatDate(to)}
        actions={
          <>
            {canPay && <Link href="/payments/new" className="btn">+ Принять оплату</Link>}
            {u.role === "OWNER" && (
              <a href={"/api/export/payments?format=xlsx&from=" + toISODate(from) + "&to=" + toISODate(to)} className="btn-sec">
                Excel
              </a>
            )}
          </>
        }
      />

      <div className="no-print mb-3 flex flex-wrap items-center gap-1.5">
        {view === "table" &&
          kindTabs.map(([k, l, n]) => (
            <Link
              key={k}
              href={"/payments" + qBase + (k !== "ALL" ? "&kind=" + k : "")}
              className={
                "whitespace-nowrap rounded-xl px-3 py-1.5 text-sm font-medium transition " +
                (kindFilter === k
                  ? "bg-brand-700 text-white shadow-sm"
                  : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")
              }
            >
              {l} <span className="ml-0.5 opacity-75">({n})</span>
            </Link>
          ))}
        <span className="flex-1" />
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm dark:bg-slate-800">
          <Link
            href={"/payments" + qBase}
            className={"rounded-lg px-3 py-1 font-medium " + (view === "table" ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}
          >
            Таблица
          </Link>
          <Link
            href={"/payments?view=calendar&month=" + monthStr}
            className={"rounded-lg px-3 py-1 font-medium " + (view === "calendar" ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}
          >
            Календарь
          </Link>
        </div>
      </div>

      {view === "calendar" ? (
        <Card>
          <PaymentsCalendar
            year={calYear}
            month={calMonth}
            todayIso={toISODate(today)}
            items={calItems}
            canPay={canPay}
          />
        </Card>
      ) : (
        <>
          <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Stat label="Всего за период" value={<Money v={total} />} tone="good" hint={list.length + " оплат"} />
            {[...byBox.entries()].slice(0, 3).map(([k, v]) => (
              <Stat key={k} label={k} value={<Money v={v} />} />
            ))}
          </div>
          <Card>
            <form className="mb-3 grid gap-2 sm:grid-cols-4">
              {kindFilter !== "ALL" && <input type="hidden" name="kind" value={kindFilter} />}
              <input type="date" name="from" defaultValue={toISODate(from)} className="input" />
              <input type="date" name="to" defaultValue={toISODate(to)} className="input" />
              <select name="cashbox" defaultValue={sp.cashbox ?? ""} className="input">
                <option value="">Все кассы</option>
                {cashboxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <button className="btn-sec">Показать</button>
            </form>
            {list.length === 0 ? (
              <Empty>Оплат за период нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Клиент</th>
                    <th>Договор</th>
                    <th className="text-right">Сумма</th>
                    <th className="hidden sm:table-cell">Вид</th>
                    <th className="hidden md:table-cell">Касса</th>
                    <th className="hidden lg:table-cell">Принял</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap">{formatDate(p.date)}</td>
                      <td>
                        <Link href={"/clients/" + p.contract.clientId} className="hover:text-[#148f47]">
                          {p.contract.client.fullName}
                        </Link>
                      </td>
                      <td>
                        <Link className="link" href={"/contracts/" + p.contractId}>
                          {u.org.contractPrefix}{p.contract.number}
                        </Link>
                      </td>
                      <td className="text-right">
                        <Link href={"/payments/" + p.id + "/receipt"}>
                          <Money v={p.amount} className="font-semibold text-[#148f47] dark:text-emerald-400" />
                        </Link>
                      </td>
                      <td className="hidden sm:table-cell">{PAYMENT_KIND_LABEL[p.kind]}</td>
                      <td className="hidden md:table-cell">{p.cashbox?.name ?? "—"}</td>
                      <td className="muted hidden lg:table-cell">{p.user?.name ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#0f2d1e]/[0.1] bg-[#f4fbf7] font-semibold dark:border-emerald-400/15 dark:bg-emerald-950/35">
                    <td colSpan={3}>
                      Всего по выборке: {list.length} оплат
                      <span className="muted ml-2 text-xs font-normal">
                        (договоров: {seenContracts.size} · по графику <Money v={contractsTotalScheduled} /> · остаток <Money v={contractsTotalRemaining} />)
                      </span>
                    </td>
                    <td className="text-right">
                      <Money v={total} className="text-[#148f47] dark:text-emerald-300" />
                    </td>
                    <td className="hidden sm:table-cell"></td>
                    <td className="hidden md:table-cell"></td>
                    <td className="hidden lg:table-cell"></td>
                  </tr>
                </tfoot>
              </Table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
