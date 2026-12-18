import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canDelete, canManageContracts } from "@/lib/access";
import { checkBlacklist } from "@/lib/blacklist";
import { PageHeader, Card, Money, Badge, Empty, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { ClientForm } from "@/components/ClientForm";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { CopyButton } from "@/components/CopyButton";
import { SubmitButton } from "@/components/SubmitButton";
import { formatPhone, waLink } from "@/lib/normalize";
import { formatDate, todayDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { appUrl } from "@/lib/url";
import { updateClient, deleteClient } from "../actions";
import { addContact } from "../../contracts/actions";
import { clientReliability, GRADE_LABEL } from "@/lib/reports";
import { debtorStatus } from "@/lib/debtors";
import { canTakePayments } from "@/lib/access";
import { formatDateTime, diffDays } from "@/lib/dates";

export default async function ClientPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const c = await prisma.client.findFirst({
    where: { id, ...clientScope(u) },
    include: { manager: true, contracts: { include: { schedule: true, payments: true, contacts: { orderBy: { createdAt: "desc" }, include: { user: true }, take: 30 } }, orderBy: { createdAt: "desc" } }, messages: { orderBy: { createdAt: "desc" }, take: 3 } },
  });
  if (!c) notFound();
  const hits = u.org.blacklistEnabled ? await checkBlacklist(u.orgId, c.phone, c.passport) : [];
  const managers = u.role === "OWNER" ? await prisma.user.findMany({ where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } }, select: { id: true, name: true } }) : undefined;
  const today = todayDate();
  const guarantorOf = await prisma.contract.findMany({ where: { orgId: u.orgId, status: "ACTIVE", guarantors: { array_contains: [{ phone: c.phone }] } }, include: { client: true }, take: 20 });
  const states = c.contracts.map((k) => ({ k, s: contractState(k, today) }));
  const activeSt = states.filter((x) => x.k.status === "ACTIVE");
  const remaining = activeSt.reduce((a, x) => a + x.s.remaining, 0);
  const overdue = activeSt.reduce((a, x) => a + x.s.overdueAmount, 0);
  const next = activeSt.map((x) => x.s.nextDue).filter(Boolean).sort((a, b) => a!.dueDate.getTime() - b!.dueDate.getTime())[0] ?? null;
  const rel = clientReliability(c.contracts, today).get(c.id);
  const payTarget = activeSt.sort((a, b) => b.s.overdueAmount - a.s.overdueAmount)[0]?.k ?? null;
  const debtWork = activeSt.filter((x) => x.s.overdueAmount > 0).map((x) => ({ ...x, ds: debtorStatus({ overdueAmount: x.s.overdueAmount, contacts: x.k.contacts, payments: x.k.payments, today }) }));
  const contacts = c.contracts.flatMap((k) => k.contacts.map((t) => ({ ...t, number: k.number }))).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()).slice(0, 15);
  const age = c.birthDate ? Math.floor(diffDays(today, c.birthDate) / 365.25) : null;
  const cabinet = appUrl("/c/" + c.publicToken);
  const update = updateClient.bind(null, c.id);
  const del = deleteClient.bind(null, c.id);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <BlacklistAlert hits={hits} />
      <PageHeader
        title={c.fullName}
        subtitle={<span><a href={"tel:+" + c.phone} className="link">{formatPhone(c.phone)}</a>{age != null ? " · " + age + " лет" : ""} · клиент с {formatDate(c.createdAt)}{c.manager ? " · менеджер " + c.manager.name : ""}</span>}
        actions={(
          <>
            {payTarget && canTakePayments(u) && <Link href={"/payments/new?contractId=" + payTarget.id} className="btn">Принять оплату</Link>}
            {canManageContracts(u) && <>
            <Link href={"/contracts/new?clientId=" + c.id} className="btn">+ Договор</Link>
            <Modal trigger="Изменить" title="Карточка клиента" triggerClass="btn-sec"><ClientForm action={update} client={c} managers={managers} /></Modal>
            </>}
          </>
        )}
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card"><div className="muted text-xs">Остаток долга</div><Money v={remaining} className="text-lg font-semibold" /></div>
        <div className="card"><div className="muted text-xs">Ближайший платёж</div>{next ? <><Money v={next.amount} className="text-lg font-semibold" /> <span className="muted text-xs">{formatDate(next.dueDate)}</span></> : <span className="text-lg">—</span>}</div>
        <div className="card"><div className="muted text-xs">Просрочено</div><Money v={overdue} className={"text-lg font-semibold " + (overdue ? "text-rose-600" : "")} /></div>
        <div className="card"><div className="muted text-xs">Платёжная дисциплина</div><div className="text-lg font-semibold">{rel ? GRADE_LABEL[rel.grade] : GRADE_LABEL.new}</div>{rel && rel.due > 0 && <div className="muted text-xs">в срок {rel.onTime} из {rel.due} · с опозданием {rel.late} · не оплачено {rel.unpaid}</div>}</div>
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Card title="Данные" className="lg:col-span-1">
          <dl className="space-y-2 text-sm">
            {[
              ["Телефон", formatPhone(c.phone)],
              ["Доп. телефон", c.phone2 ? formatPhone(c.phone2) : "—"],
              ["Паспорт", c.passport ?? "—"],
              ["Выдан", c.passportIssued ?? "—"],
              ["Дата рождения", formatDate(c.birthDate)],
              ["Адрес", c.address ?? "—"],
              ["Работа", c.workplace ?? "—"],
              ["Поручитель / родственник", c.guarantor ?? "—"],
              ["Заметки", c.notes ?? "—"],
            ].map(([k, v]) => (
              <div key={k}><dt className="muted text-xs">{k}</dt><dd className="whitespace-pre-wrap">{v}</dd></div>
            ))}
          </dl>
          <div className="mt-4 flex flex-wrap gap-2">
            <a href={"tel:+" + c.phone} className="btn-sec btn-sm">Позвонить</a>
            <a href={waLink(c.phone, "Здравствуйте, " + c.fullName.split(" ")[1] + "!")} target="_blank" rel="noreferrer" className="btn-sec btn-sm">WhatsApp</a>
            {canManageContracts(u) && <Link href={"/blacklist?phone=" + c.phone + "&passport=" + (c.passport ?? "") + "&fullName=" + encodeURIComponent(c.fullName)} className="btn-sec btn-sm">В чёрный список</Link>}
          </div>
        </Card>
        <div className="space-y-4 lg:col-span-2">
          <Card title="Договоры">
            {c.contracts.length === 0 ? <Empty>Договоров пока нет</Empty> : (
              <Table>
                <thead><tr><th>№</th><th>Товар</th><th>Сумма</th><th>Остаток</th><th>Статус</th></tr></thead>
                <tbody>
                  {c.contracts.map((k) => {
                    const s = contractState(k, today);
                    return (
                      <tr key={k.id}>
                        <td><Link href={"/contracts/" + k.id} className="link">{u.org.contractPrefix}{k.number}</Link></td>
                        <td>{k.productName}</td>
                        <td><Money v={k.total} /></td>
                        <td><Money v={s.remaining} /></td>
                        <td>{s.overdueAmount > 0 && k.status === "ACTIVE" ? <Badge tone="red">просрочка {s.overdueDays} дн.</Badge> : <Badge tone={k.status === "ACTIVE" ? "green" : "slate"}>{CONTRACT_STATUS_LABEL[k.status]}</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
          {guarantorOf.length > 0 && (
            <Card title="Поручитель по договорам">
              <ul className="space-y-1 text-sm">{guarantorOf.map((g) => <li key={g.id}><Link className="link" href={"/contracts/" + g.id}>{u.org.contractPrefix}{g.number}</Link> · {g.client.fullName} · {g.productName}</li>)}</ul>
            </Card>
          )}
          {(debtWork.length > 0 || contacts.length > 0) && (
            <Card title="Работа с долгом">
              {debtWork.map(({ k, s, ds }) => (
                <form key={k.id} action={addContact.bind(null, k.id)} className="mb-3 space-y-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                  <input type="hidden" name="back" value={"/clients/" + c.id} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Link href={"/contracts/" + k.id} className="link font-medium">{u.org.contractPrefix}{k.number}</Link>
                    <Badge tone="red">просрочено <Money v={s.overdueAmount} /> · {s.overdueDays} дн.</Badge>
                    {ds.promised && ds.promise && <Badge tone="amber">обещал {formatDate(ds.promise.promiseDate)}</Badge>}
                    {ds.reason && <span className="text-xs text-amber-700 dark:text-amber-400">{ds.reason}</span>}
                  </div>
                  <div className="grid gap-2 sm:grid-cols-6">
                    <select name="type" defaultValue="CALL" className="input sm:col-span-2"><option value="CALL">Звонок</option><option value="MESSAGE">Сообщение</option><option value="VISIT">Встреча</option><option value="PROMISE">Обещал оплатить</option><option value="NOTE">Заметка</option></select>
                    <input name="text" placeholder="Что сказал" className="input sm:col-span-4" />
                    <input name="promiseDate" type="date" className="input sm:col-span-2" title="Дата обещанной оплаты" />
                    <input name="promiseAmount" inputMode="decimal" placeholder="Сумма обещания, ₽" className="input sm:col-span-2" />
                    <SubmitButton className="btn sm:col-span-2">Записать</SubmitButton>
                  </div>
                </form>
              ))}
              {contacts.length > 0 && (
                <ul className="space-y-1 text-sm">{contacts.map((t) => <li key={t.id} className="flex flex-wrap gap-2"><span className="muted text-xs">{formatDateTime(t.createdAt)} · {u.org.contractPrefix}{t.number} · {t.user?.name ?? "—"}</span><span>{t.type === "PROMISE" && t.promiseDate ? "обещал " + formatDate(t.promiseDate) + (t.promiseAmount ? " · " + formatRub(t.promiseAmount) : "") + ". " : ""}{t.text}</span></li>)}</ul>
              )}
            </Card>
          )}
          {c.messages.length > 0 && (
            <Card title="Обращения из кабинета" actions={<Link href={"/inbox?client=" + c.id} className="link text-sm">Переписка →</Link>}>
              <ul className="space-y-1 text-sm">{c.messages.map((m) => <li key={m.id}><span className="muted text-xs">{formatDateTime(m.createdAt)} · {m.fromClient ? "клиент" : "вы"}{m.fromClient && !m.readAt ? " · новое" : ""}</span><div className="line-clamp-2">{m.text}</div></li>)}</ul>
            </Card>
          )}
          <Card title="Кабинет клиента">
            <p className="muted mb-2 text-sm">Клиент открывает по ссылке свой график и оплаты — без пароля. Не публикуйте ссылку открыто.</p>
            <div className="flex flex-wrap items-center gap-2">
              <code className="max-w-full truncate rounded-lg bg-slate-100 px-2 py-1 text-xs dark:bg-slate-800">{cabinet}</code>
              <CopyButton text={cabinet} />
              <a className="btn-sec btn-sm" target="_blank" rel="noreferrer" href={waLink(c.phone, "Ваш график платежей: " + cabinet)}>Отправить в WhatsApp</a>
            </div>
          </Card>
          {canDelete(u) && c.contracts.length === 0 && (
            <form action={del}><SubmitButton className="btn-danger btn-sm" confirm="Удалить клиента?">Удалить клиента</SubmitButton></form>
          )}
        </div>
      </div>
    </div>
  );
}
