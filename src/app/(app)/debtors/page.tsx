import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope, canTakePayments } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Money, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { todayDate, formatDate, toISODate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { contractState } from "@/lib/stats";
import { formatPhone } from "@/lib/normalize";
import { addContact, remindNow } from "../contracts/actions";
import { debtorStatus, riskScore } from "@/lib/debtors";

export const metadata = { title: "Должники" };

export default async function DebtorsPage({ searchParams }: { searchParams: Promise<{ tab?: string; min?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const rawTab = sp.tab ?? "all";
  const tab = rawTab === "overdue" ? "all" : rawTab;
  const today = todayDate();
  const canPay = canTakePayments(u);
  const contracts = await prisma.contract.findMany({
    where: { ...contractScope(u), status: "ACTIVE" },
    include: { client: true, schedule: true, payments: true, manager: true, contacts: { orderBy: { createdAt: "desc" }, take: 20 } },
  });
  const rows = contracts.map((c) => {
    const s = contractState(c, today);
    const lastContact = c.contacts[0] ?? null;
    const ds = debtorStatus({ overdueAmount: s.overdueAmount, contacts: c.contacts, payments: c.payments, today });
    const promise = ds.promise && !ds.promiseKept ? ds.promise : null;
    const brokenPromise = ds.broken;
    const dueToday = c.schedule.find((it) => it.dueDate.getTime() === today.getTime() && it.paidAmount < it.amount);
    return { c, s, lastContact, promise, brokenPromise, dueToday, ds, risk: riskScore(s.overdueAmount, s.overdueDays) };
  });
  const minDays = parseInt(sp.min ?? "0", 10) || 0;
  const overdue = rows.filter((r) => r.s.overdueAmount > 0 && r.s.overdueDays >= minDays).sort((a, b) => b.risk - a.risk);
  const today_ = rows.filter((r) => r.dueToday);
  const call = rows.filter((r) => r.ds.contactToday).sort((a, b) => Number(b.ds.broken) - Number(a.ds.broken) || b.risk - a.risk);
  const noContact = rows.filter((r) => r.s.overdueAmount > 0 && r.c.contacts.length === 0).sort((a, b) => b.risk - a.risk);
  const promises = rows.filter((r) => r.ds.promised).sort((a, b) => a.promise!.promiseDate!.getTime() - b.promise!.promiseDate!.getTime());
  const broken = rows.filter((r) => r.brokenPromise && r.s.overdueAmount > 0).sort((a, b) => b.risk - a.risk);
  const shown =
    tab === "call"
      ? call
      : tab === "nocontact"
        ? noContact
        : tab === "today"
          ? today_
          : tab === "promises"
            ? promises
            : tab === "broken"
              ? broken
              : overdue;
  const totalOverdue = overdue.reduce((a, r) => a + r.s.overdueAmount, 0);
  const shownSum = shown.reduce(
    (a, r) => a + (tab === "today" && r.dueToday ? r.dueToday.amount - r.dueToday.paidAmount + r.s.overdueAmount : r.s.overdueAmount),
    0
  );
  const buckets = [
    [1, 7],
    [8, 30],
    [31, 90],
    [91, 100000],
  ].map(([a, b]) => ({
    label: b > 9999 ? "90+ дн." : a + "–" + b + " дн.",
    sum: overdue.filter((r) => r.s.overdueDays >= a && r.s.overdueDays <= b).reduce((s, r) => s + r.s.overdueAmount, 0),
  }));
  const tabs = [
    ["all", "Все", overdue.length],
    ["call", "Связаться сегодня", call.length],
    ["nocontact", "Без контакта", noContact.length],
    ["promises", "Обещали", promises.length],
    ["broken", "Нарушили", broken.length],
    ["today", "Платят сегодня", today_.length],
  ] as const;
  const backUrl = "/debtors?tab=" + tab + (minDays ? "&min=" + minDays : "");

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Должники"
        subtitle={"Всего просрочено: " + formatRub(totalOverdue) + " · без штрафов и пеней"}
        actions={u.role === "OWNER" && <a href="/api/export/debtors?format=xlsx" className="btn-sec">Excel</a>}
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {buckets.map((b) => (
          <Stat key={b.label} label={"Просрочка " + b.label} value={<Money v={b.sum} />} tone={b.sum ? "bad" : "default"} />
        ))}
      </div>
      <div className="no-print mb-3 flex flex-wrap gap-1.5">
        {tabs.map(([k, l, n]) => (
          <Link
            key={k}
            href={"/debtors?tab=" + k}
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
        {shown.length === 0 ? (
          <Empty>{tab === "all" ? "Просрочек нет — все платят по графику" : "В этой вкладке записей нет"}</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Клиент</th>
                <th>Договор</th>
                <th>{tab === "today" ? "К оплате" : "Просрочено"}</th>
                <th>Дней</th>
                <th className="hidden md:table-cell">Последний контакт</th>
                <th className="hidden sm:table-cell">Договорённость</th>
                <th className="hidden lg:table-cell">Ответственный</th>
                <th className="no-print text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {shown.map(({ c, s, lastContact, promise, brokenPromise, dueToday, ds }) => (
                <tr key={c.id}>
                  <td>
                    <Link href={"/clients/" + c.clientId} className="font-semibold hover:text-[#148f47]">
                      {c.client.fullName}
                    </Link>
                    <div>
                      <a href={"tel:+" + c.client.phone} className="muted text-xs hover:text-[#148f47]">
                        {formatPhone(c.client.phone)}
                      </a>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-1 sm:hidden">
                      {promise ? (
                        <Badge tone={brokenPromise ? "red" : "amber"}>
                          {brokenPromise ? "Нарушил " : "Обещал "}
                          {formatDate(promise.promiseDate)}
                        </Badge>
                      ) : null}
                      {ds.reason ? <span className="text-[11px] text-amber-700 dark:text-amber-400">{ds.reason}</span> : null}
                    </div>
                  </td>
                  <td>
                    <Link href={"/contracts/" + c.id} className="link font-medium">
                      {u.org.contractPrefix}{c.number}
                    </Link>
                    <div className="muted max-w-36 truncate text-xs">{c.productName}</div>
                  </td>
                  <td>
                    <Money
                      v={tab === "today" && dueToday ? dueToday.amount - dueToday.paidAmount + s.overdueAmount : s.overdueAmount}
                      className="font-semibold text-rose-600 dark:text-rose-400"
                    />
                  </td>
                  <td>{s.overdueDays ? <Badge tone={s.overdueDays > 30 ? "red" : "amber"}>{s.overdueDays} дн.</Badge> : "—"}</td>
                  <td className="muted hidden text-xs md:table-cell">
                    {lastContact ? (
                      <>
                        <div className="font-medium text-slate-700 dark:text-slate-200">{formatDate(lastContact.createdAt)}</div>
                        {lastContact.text && <div className="max-w-52 truncate">{lastContact.text}</div>}
                      </>
                    ) : (
                      <span>не было</span>
                    )}
                    {ds.reason && <div className="text-xs text-amber-700 dark:text-amber-400">{ds.reason}</div>}
                  </td>
                  <td className="hidden sm:table-cell">
                    {promise ? (
                      <Badge tone={brokenPromise ? "red" : "amber"}>
                        {formatDate(promise.promiseDate)}
                        {promise.promiseAmount ? " · " + formatRub(promise.promiseAmount) : ""}
                      </Badge>
                    ) : (
                      <span className="muted text-xs">—</span>
                    )}
                  </td>
                  <td className="muted hidden text-xs lg:table-cell">{c.manager?.name ?? "—"}</td>
                  <td className="no-print whitespace-nowrap text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1">
                      <a href={"tel:+" + c.client.phone} className="btn-sec btn-sm" title="Позвонить">
                        ✆
                      </a>
                      <form action={remindNow.bind(null, c.id)} className="inline">
                        <SubmitButton className="btn-sec btn-sm">WA</SubmitButton>
                      </form>
                      <Modal trigger="Контакт" title={"Контакт: " + c.client.fullName} triggerClass="btn-sec btn-sm">
                        <form action={addContact.bind(null, c.id)} className="space-y-3">
                          <input type="hidden" name="back" value={backUrl} />
                          <label className="block">
                            <span className="label">Тип контакта</span>
                            <select name="type" defaultValue="PROMISE" className="input">
                              <option value="PROMISE">Обещал оплатить</option>
                              <option value="CALL">Звонок</option>
                              <option value="MESSAGE">Сообщение</option>
                              <option value="VISIT">Встреча</option>
                              <option value="NOTE">Заметка</option>
                            </select>
                          </label>
                          <div className="grid grid-cols-2 gap-2">
                            <label className="block">
                              <span className="label">Дата обещания</span>
                              <input type="date" name="promiseDate" defaultValue={toISODate(today)} className="input" />
                            </label>
                            <label className="block">
                              <span className="label">Сумма, ₽</span>
                              <input name="promiseAmount" inputMode="decimal" placeholder="Необязательно" className="input" />
                            </label>
                          </div>
                          <label className="block">
                            <span className="label">Комментарий</span>
                            <textarea name="text" rows={2} placeholder="О чём договорились" className="input" />
                          </label>
                          <SubmitButton>Сохранить</SubmitButton>
                        </form>
                      </Modal>
                      {canPay && (
                        <Link href={"/payments/new?contractId=" + c.id} className="btn btn-sm">
                          Оплата
                        </Link>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-[#0f2d1e]/[0.1] bg-[#f4fbf7] font-semibold dark:border-emerald-400/15 dark:bg-emerald-950/35">
                <td colSpan={2}>Всего по выборке: {shown.length}</td>
                <td><Money v={shownSum} className="text-rose-600 dark:text-rose-400" /></td>
                <td colSpan={5}></td>
              </tr>
            </tfoot>
          </Table>
        )}
        {tab === "all" && (
          <form className="no-print mt-3 flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="tab" value="all" />
            <span className="muted">Просрочка от</span>
            <input name="min" type="number" min={0} defaultValue={minDays} className="input w-24" />
            <span className="muted">дней</span>
            <button className="btn-sec btn-sm">Фильтр</button>
          </form>
        )}
      </Card>
    </div>
  );
}
