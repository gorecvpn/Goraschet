import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Card, Money, Badge, Progress, Table } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import { CopyButton } from "@/components/CopyButton";
import { todayDate, formatDate, formatDateTime } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { sendClientMessage } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Мой график платежей", robots: { index: false } };

export default async function ClientCabinet({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ sent?: string; err?: string }> }) {
  const { token } = await params;
  const sp = await searchParams;
  const client = await prisma.client.findUnique({
    where: { publicToken: token },
    include: { org: true, messages: { orderBy: { createdAt: "desc" }, take: 20 }, contracts: { where: { status: { not: "CANCELLED" } }, include: { schedule: { orderBy: { index: "asc" } }, payments: { orderBy: { date: "desc" } } }, orderBy: { createdAt: "desc" } } },
  });
  if (!client) notFound();
  const today = todayDate();
  const req = client.org.requisites[0];
  return (
    <PublicShell org={client.org.name}>
      <div className="sber-banner mb-6 p-6 sm:p-7">
        <div className="relative z-10">
          <span className="inline-block rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200">
            Личный кабинет клиента
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight sm:text-3xl">
            Ассаляму алейкум, {client.fullName.split(" ")[1] ?? client.fullName}!
          </h1>
          <p className="mt-1.5 text-sm text-emerald-100/80">Здесь ваш график платежей, все оплаты и связь с компанией.</p>
        </div>
      </div>

      {client.contracts.length === 0 && <Card>Активных договоров нет.</Card>}
      <div className="stagger space-y-4">
        {client.contracts.map((c) => {
          const s = contractState(c, today);
          const effectiveTotal = Math.max(1, c.total - c.payoffDiscount);
          const pct = Math.min(100, Math.round((s.collected * 100) / effectiveTotal));
          return (
            <Card key={c.id} title={"Договор " + client.org.contractPrefix + c.number + " — " + c.productName} actions={<Badge tone={c.status === "ACTIVE" ? (s.overdueAmount ? "red" : "green") : "blue"}>{s.overdueAmount && c.status === "ACTIVE" ? "Есть просрочка" : CONTRACT_STATUS_LABEL[c.status]}</Badge>}>
              <div className="mb-4 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div className="rounded-2xl bg-[#f1fcf5] p-3 dark:bg-emerald-950/35"><div className="muted text-xs">Сумма договора</div><Money v={c.total} className="font-bold tabular-nums" /></div>
                <div className="rounded-2xl bg-[#f1fcf5] p-3 dark:bg-emerald-950/35"><div className="muted text-xs">Оплачено</div><Money v={s.collected} className="font-bold text-[#148f47] tabular-nums dark:text-emerald-400" /></div>
                <div className="rounded-2xl bg-[#f1fcf5] p-3 dark:bg-emerald-950/35"><div className="muted text-xs">Осталось</div><Money v={s.remaining} className="font-bold tabular-nums" /></div>
                <div className="rounded-2xl bg-[#f1fcf5] p-3 dark:bg-emerald-950/35"><div className="muted text-xs">Следующий платёж</div>{s.nextDue ? <><Money v={s.nextDue.amount} className="font-bold tabular-nums" /> <span className="muted block text-xs">{formatDate(s.nextDue.dueDate)}</span></> : "—"}</div>
              </div>
              <div className="mb-1.5 flex items-center justify-between text-xs">
                <span className="muted">Погашение по договору Мурабаха</span>
                <span className="font-bold text-[#138a40] tabular-nums dark:text-emerald-300">{pct}%</span>
              </div>
              <Progress value={s.collected} max={effectiveTotal} />
              {s.overdueAmount > 0 && <p className="mt-3 rounded-2xl bg-rose-50 p-3.5 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200">Не оплачено в срок: <Money v={s.overdueAmount} className="font-bold tabular-nums" />. Штрафов и пеней нет — сумма договора не увеличивается. Если нужен перенос даты, напишите нам ниже.</p>}
              <h3 className="mb-1.5 mt-5 text-sm font-bold">График ежемесячных платежей</h3>
              <Table>
                <thead>
                  <tr>
                    <th className="w-10">№</th>
                    <th>Дата</th>
                    <th>Сумма</th>
                    <th>Статус</th>
                  </tr>
                </thead>
                <tbody>{c.schedule.map((it) => (
                  <tr key={it.id}>
                    <td className="muted tabular-nums">{it.index}</td>
                    <td className="whitespace-nowrap tabular-nums">{formatDate(it.dueDate)}</td>
                    <td className="tabular-nums">
                      <Money v={it.amount} className="font-semibold" />
                      {it.paidAmount > 0 && it.paidAmount < it.amount && (
                        <div className="muted text-[11px]">внесено <Money v={it.paidAmount} /></div>
                      )}
                    </td>
                    <td>{it.paidAmount >= it.amount ? <Badge tone="green">оплачен</Badge> : it.dueDate < today ? <Badge tone="red">не оплачен</Badge> : it.paidAmount > 0 ? <Badge tone="amber">частично</Badge> : <Badge>ожидается</Badge>}</td>
                  </tr>
                ))}</tbody>
              </Table>
              {c.payments.length > 0 && (
                <>
                  <h3 className="mb-1.5 mt-5 text-sm font-bold">Оплаты</h3>
                  <ul className="space-y-1.5 text-sm">{c.payments.map((p) => <li key={p.id} className="flex justify-between"><span className="muted">{formatDate(p.date)} · {PAYMENT_KIND_LABEL[p.kind]}</span><Money v={p.amount} className="font-semibold" /></li>)}</ul>
                </>
              )}
            </Card>
          );
        })}
      </div>

      <Card title="Написать нам" className="mt-4 scroll-mt-4" actions={<span id="msg" />}>
        {client.messages.length > 0 && (
          <ul className="mb-3 max-h-72 space-y-2 overflow-y-auto">{[...client.messages].reverse().map((m) => (
            <li key={m.id} className={"max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm " + (m.fromClient ? "ml-auto bg-[#19b965] text-white" : "bg-[#f1fcf5] dark:bg-emerald-950/45")}>
              <div className="whitespace-pre-wrap">{m.text}</div>
              <div className={"mt-0.5 text-[11px] " + (m.fromClient ? "text-white/75" : "muted")}>{formatDateTime(m.createdAt)}{m.fromClient ? "" : " · " + client.org.name}</div>
            </li>
          ))}</ul>
        )}
        {sp.sent && <p className="mb-2 text-sm font-medium text-[#148f47]">Сообщение отправлено — ответ появится здесь.</p>}
        {sp.err && <p className="mb-2 text-sm font-medium text-rose-600">{sp.err}</p>}
        <form action={sendClientMessage.bind(null, token)} className="space-y-2.5">
          <textarea name="text" required maxLength={1000} rows={3} placeholder="Вопрос по оплате, перенос платежа, другое" className="input" />
          <SubmitButton className="btn">Отправить</SubmitButton>
        </form>
      </Card>
      {req && (
        <Card title="Реквизиты для оплаты" className="mt-4" actions={<CopyButton text={req} label="Скопировать" />}>
          <p className="whitespace-pre-wrap text-sm">{req}</p>
        </Card>
      )}
      {client.org.phone && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <a className="btn-sec btn-sm" href={"tel:+" + client.org.phone}>Позвонить: +{client.org.phone}</a>
          <a
            className="btn-sec btn-sm"
            href={"https://wa.me/" + client.org.phone.replace(/D/g, "")}
            target="_blank"
            rel="noopener noreferrer"
          >
            Написать в WhatsApp
          </a>
        </div>
      )}
    </PublicShell>
  );
}
