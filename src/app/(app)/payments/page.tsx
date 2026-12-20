import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, cashboxScope, canTakePayments } from "@/lib/access";
import { PageHeader, Card } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { PaymentsList } from "@/components/lists/PaymentsList";
import { PaymentsCalendar, type CalendarScheduleItem } from "@/components/PaymentsCalendar";
import { todayDate, startOfMonth, endOfMonth, parseDate, toISODate, formatDate } from "@/lib/dates";
import { PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { formatLastEdited, getLastEditedMap } from "@/lib/lastEdited";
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

  const paymentAuditMap = await getLastEditedMap(
    u.orgId,
    "payment",
    allList.map((p) => p.id),
  );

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

      {view === "calendar" && (
        <div className="no-print mb-3 flex justify-end">
          <div className="flex shrink-0 gap-1 rounded-full bg-[#e6f3ec] p-1 text-sm dark:bg-emerald-950/70">
            <Link href={"/payments" + qBase} className="rounded-full px-3 py-1 font-medium text-slate-500 dark:text-slate-400">Таблица</Link>
            <Link href={"/payments?view=calendar&month=" + monthStr} className="rounded-full px-3 py-1 font-medium bg-white shadow-sm dark:bg-emerald-900/70">Календарь</Link>
          </div>
        </div>
      )}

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
        <PaymentsList
          rows={allList.map((p) => ({
            id: p.id,
            date: formatDate(p.date),
            dateIso: toISODate(p.date),
            createdAt: p.createdAt.toISOString(),
            clientId: p.contract.clientId,
            clientName: p.contract.client.fullName,
            contractId: p.contractId,
            contractNumber: u.org.contractPrefix + p.contract.number,
            amount: p.amount,
            kind: p.kind,
            kindLabel: PAYMENT_KIND_LABEL[p.kind],
            cashbox: p.cashbox?.name ?? "",
            user: p.user?.name ?? "",
            lastEdited:
              formatLastEdited(
                paymentAuditMap.get(p.id) ?? {
                  actor: p.user?.name?.trim() || "Система",
                  at: p.createdAt,
                },
              ) ?? "",
          }))}
          initialKind={kindFilter}
          viewSwitch={
            <div className="flex shrink-0 gap-1 rounded-full bg-[#e6f3ec] p-1 text-sm dark:bg-emerald-950/70">
            <Link href={"/payments" + qBase} className="rounded-full px-3 py-1 font-medium bg-white shadow-sm dark:bg-emerald-900/70">Таблица</Link>
            <Link href={"/payments?view=calendar&month=" + monthStr} className="rounded-full px-3 py-1 font-medium text-slate-500 dark:text-slate-400">Календарь</Link>
          </div>
          }
          filters={
            <form className="grid gap-2 sm:grid-cols-4">
              {kindFilter !== "ALL" && <input type="hidden" name="kind" value={kindFilter} />}
              <input type="date" name="from" defaultValue={toISODate(from)} className="input" aria-label="С даты" />
              <input type="date" name="to" defaultValue={toISODate(to)} className="input" aria-label="По дату" />
              <select name="cashbox" defaultValue={sp.cashbox ?? ""} className="input" aria-label="Касса">
                <option value="">Все кассы</option>
                {cashboxes.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
              <button className="btn-sec">Показать</button>
            </form>
          }
        />
      )}
    </div>
  );
}
