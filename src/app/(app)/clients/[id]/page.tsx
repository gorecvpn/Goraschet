import Link from "next/link";
import { notFound } from "next/navigation";
import { appUrl } from "@/lib/url";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canDelete, canManageContracts, canTakePayments } from "@/lib/access";
import { checkBlacklist } from "@/lib/blacklist";
import { Card, Money, Badge, Empty } from "@/components/ui";
import { CopyButton } from "@/components/CopyButton";
import { Flash } from "@/components/Flash";
import { RecordRecent } from "@/components/RecentItems";
import { Modal } from "@/components/Modal";
import { PhotoGallery } from "@/components/PhotoGallery";
import { ClientForm } from "@/components/ClientForm";
import { BlacklistAlert } from "@/components/BlacklistAlert";
import { SubmitButton } from "@/components/SubmitButton";
import { ListCard, ListEmpty, ListRowLink } from "@/components/lists/ListKit";
import { ClientDetailView, ClientTabButton } from "@/components/details/ClientDetailView";
import { formatPhone, waLink } from "@/lib/normalize";
import { formatDate, formatDateTime, todayDate, diffDays } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { updateClient, deleteClient } from "../actions";
import { addContact } from "../../contracts/actions";
import { clientReliability, GRADE_LABEL } from "@/lib/reports";
import { debtorStatus } from "@/lib/debtors";
import { formatLastEdited, getLastEdited } from "@/lib/lastEdited";

function pluralContractsDat(n: number) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "договору";
  return "договорам";
}

function formatDueDelta(dueDate: Date, today: Date) {
  const d = diffDays(dueDate, today);
  if (d < 0) return { text: "просрочен " + Math.abs(d) + " дн.", overdue: true };
  if (d === 0) return { text: "сегодня", overdue: false };
  return { text: "через " + d + " дн.", overdue: false };
}

export default async function ClientPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ ok?: string; err?: string; tab?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const u = await requireUser();
  const c = await prisma.client.findFirst({
    where: { id, ...clientScope(u) },
    include: {
      manager: true,
      photos: {
        orderBy: { createdAt: "desc" },
        select: { id: true, category: true, label: true, mimeType: true, sizeBytes: true, createdAt: true },
      },
      contracts: {
        include: {
          schedule: { orderBy: { index: "asc" } },
          payments: {
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            include: { cashbox: true, user: true },
          },
          contacts: { orderBy: { createdAt: "desc" }, include: { user: true }, take: 30 },
        },
        orderBy: { createdAt: "desc" },
      },
      messages: { orderBy: { createdAt: "desc" }, take: 3 },
    },
  });
  if (!c) notFound();

  const hits = u.org.blacklistEnabled ? await checkBlacklist(u.orgId, c.phone, c.passport) : [];
  const managers =
    u.role === "OWNER"
      ? await prisma.user.findMany({
          where: { orgId: u.orgId, active: true, role: { in: ["OWNER", "MANAGER"] } },
          select: { id: true, name: true },
        })
      : undefined;
  const lastEditedLabel = formatLastEdited(await getLastEdited(u.orgId, "client", c.id));
  const today = todayDate();
  const guarantorOf = await prisma.contract.findMany({
    where: { orgId: u.orgId, status: "ACTIVE", guarantors: { array_contains: [{ phone: c.phone }] } },
    include: { client: true },
    take: 20,
  });

  const states = c.contracts.map((k) => ({ k, s: contractState(k, today) }));
  const activeSt = states.filter((x) => x.k.status === "ACTIVE");
  const remaining = activeSt.reduce((a, x) => a + x.s.remaining, 0);
  const overdue = activeSt.reduce((a, x) => a + x.s.overdueAmount, 0);
  const next =
    activeSt
      .map((x) => x.s.nextDue)
      .filter(Boolean)
      .sort((a, b) => a!.dueDate.getTime() - b!.dueDate.getTime())[0] ?? null;
  const nextDelta = next ? formatDueDelta(next.dueDate, today) : null;
  const rel = clientReliability(c.contracts, today).get(c.id);
  const payTarget = [...activeSt].sort((a, b) => b.s.overdueAmount - a.s.overdueAmount)[0]?.k ?? null;
  const debtWork = activeSt
    .filter((x) => x.s.overdueAmount > 0)
    .map((x) => ({
      ...x,
      ds: debtorStatus({
        overdueAmount: x.s.overdueAmount,
        contacts: x.k.contacts,
        payments: x.k.payments,
        today,
      }),
    }));
  const contacts = c.contracts
    .flatMap((k) => k.contacts.map((t) => ({ ...t, number: k.number })))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
    .slice(0, 25);
  const allPayments = c.contracts
    .flatMap((k) =>
      k.payments.map((p) => ({
        ...p,
        contractId: k.id,
        contractNumber: u.org.contractPrefix + k.number,
        productName: k.productName,
      })),
    )
    .sort((a, b) => b.date.getTime() - a.date.getTime() || b.createdAt.getTime() - a.createdAt.getTime());
  const totalPaid = allPayments.reduce((sum, p) => sum + p.amount, 0);

  const age = c.birthDate ? Math.floor(diffDays(today, c.birthDate) / 365.25) : null;
  const cabinet = appUrl("/c/" + c.publicToken);
  const greetingName = c.fullName.split(" ")[1] ?? c.fullName;
  const waGreeting = waLink(c.phone, "Здравствуйте, " + greetingName + "!");
  const blacklistHref =
    "/blacklist?phone=" +
    c.phone +
    "&passport=" +
    (c.passport ?? "") +
    "&fullName=" +
    encodeURIComponent(c.fullName);
  const update = updateClient.bind(null, c.id);
  const del = deleteClient.bind(null, c.id);
  const canManage = canManageContracts(u);
  const payHref = payTarget && canTakePayments(u) ? "/payments/new?contractId=" + payTarget.id : null;
  const onTimePct = rel && rel.due > 0 ? Math.round((rel.onTime / rel.due) * 100) : null;

  const contractRow = ({ k, s }: (typeof states)[number]) => {
    const num = u.org.contractPrefix + k.number;
    const termLabel = k.intervalDays ? k.termMonths + " плат." : k.termMonths + " мес.";
    const perPay = k.schedule[0]?.amount ?? 0;
    const hasOverdue = s.overdueAmount > 0 && k.status === "ACTIVE";
    return (
      <ListRowLink
        key={k.id}
        href={"/contracts/" + k.id}
        className="flex items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 transition first:border-t-0 hover:bg-[#f4fbf7] active:bg-[#eaf6ef] dark:border-emerald-400/15 dark:hover:bg-emerald-950/35"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold tracking-tight">{num}</span>
            {hasOverdue ? (
              <Badge tone="red">просрочка {s.overdueDays} дн.</Badge>
            ) : k.status !== "ACTIVE" ? (
              <Badge tone={k.status === "CLOSED" ? "blue" : "slate"}>{CONTRACT_STATUS_LABEL[k.status]}</Badge>
            ) : null}
          </div>
          <p className="truncate text-xs text-slate-600 dark:text-emerald-100/75">{k.productName}</p>
          <p className="muted truncate text-xs">
            {formatDate(k.startDate)} · {termLabel}
            {perPay > 0 ? " · " + formatRub(perPay) + (k.intervalDays ? "/пл." : "/мес.") : ""}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2 text-right">
          <div>
            <div className="muted text-[11px] leading-tight">
              {k.status === "ACTIVE" ? "остаток" : "сумма"}
            </div>
            <Money
              v={k.status === "ACTIVE" ? s.remaining : k.total}
              className={"text-sm font-semibold " + (hasOverdue ? "text-rose-600 dark:text-rose-400" : "")}
            />
          </div>
          <svg viewBox="0 0 24 24" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
            <path d="m9 18 6-6-6-6" />
          </svg>
        </div>
      </ListRowLink>
    );
  };

  const overviewTab = (
    <div className="space-y-3.5">
      {/* Unified summary card */}
      <section className="card overflow-hidden !p-0">
        <div className="p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <span className="muted text-xs font-medium">Остаток долга</span>
            {overdue > 0 && (
              <Badge tone="red">
                просрочено <Money v={overdue} />
              </Badge>
            )}
          </div>
          <Money v={remaining} className="mt-1 block text-3xl font-bold tracking-tight" />
          <p className="muted mt-0.5 text-xs">
            {activeSt.length > 0
              ? "по " + activeSt.length + " " + pluralContractsDat(activeSt.length)
              : "нет активных договоров"}
          </p>
          {lastEditedLabel && (
            <p className="mt-2 text-[11px] text-[#567164] dark:text-emerald-200/55">{lastEditedLabel}</p>
          )}
        </div>
        <div className="grid grid-cols-2 divide-x divide-[#0f2d1e]/[0.07] border-t border-[#0f2d1e]/[0.07] dark:divide-emerald-400/15 dark:border-emerald-400/15">
          <div className="p-4">
            <div className="muted text-xs">Следующий платёж</div>
            {next ? (
              <>
                <Money
                  v={next.amount}
                  className="mt-1 block text-lg font-bold tracking-tight sm:text-xl"
                />
                <p
                  className={
                    "mt-0.5 truncate text-xs " +
                    (nextDelta?.overdue ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                  }
                >
                  {formatDate(next.dueDate)} · {nextDelta?.text}
                </p>
              </>
            ) : (
              <>
                <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                <p className="muted mt-0.5 text-xs">график закрыт</p>
              </>
            )}
          </div>
          <div className="p-4">
            <div className="muted text-xs">Платит в срок</div>
            {onTimePct != null && rel ? (
              <>
                <div className="mt-1 text-lg font-bold tracking-tight sm:text-xl">{onTimePct}%</div>
                <p className="muted mt-0.5 truncate text-xs">
                  {rel.onTime} из {rel.due} · {GRADE_LABEL[rel.grade]}
                </p>
              </>
            ) : (
              <>
                <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                <p className="muted mt-0.5 text-xs">нет наступивших взносов</p>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Compact Contracts preview card */}
      <ListCard>
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                <path d="M14 2v6h6M8 13h8M8 17h5" />
              </svg>
            </span>
            <h2 className="text-sm font-semibold">Договоры</h2>
          </div>
          <div className="flex items-center gap-2">
            {c.contracts.length > 3 && (
              <ClientTabButton
                to="contracts"
                className="cursor-pointer text-xs font-medium text-[#148f47] hover:underline dark:text-emerald-300"
              >
                Все ({c.contracts.length})
              </ClientTabButton>
            )}
            {canManage && (
              <Link
                href={"/contracts/new?clientId=" + c.id}
                className="text-xs font-semibold text-[#148f47] hover:underline dark:text-emerald-300"
              >
                + Новый
              </Link>
            )}
          </div>
        </div>
        {states.length === 0 ? (
          <ListEmpty>Договоров пока нет</ListEmpty>
        ) : (
          <div>{states.slice(0, 3).map(contractRow)}</div>
        )}
      </ListCard>

      {/* Payment discipline card */}
      <section className="card">
        <div className="mb-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="flex size-7 items-center justify-center rounded-lg bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300">
              <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
              </svg>
            </span>
            <h2 className="text-sm font-semibold">Платёжная дисциплина</h2>
          </div>
          {rel && rel.due > 0 && (
            <Badge tone={rel.grade === "good" ? "green" : rel.grade === "mid" ? "amber" : "red"}>
              {GRADE_LABEL[rel.grade]}
            </Badge>
          )}
        </div>
        {rel && rel.due > 0 ? (
          <div className="space-y-3">
            <div className="flex h-2.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
              {rel.onTime > 0 && (
                <div
                  className="bg-[#16a34a]"
                  style={{ width: (rel.onTime / rel.due) * 100 + "%" }}
                  title={"В срок: " + rel.onTime}
                />
              )}
              {rel.late > 0 && (
                <div
                  className="bg-amber-400"
                  style={{ width: (rel.late / rel.due) * 100 + "%" }}
                  title={"С опозданием: " + rel.late}
                />
              )}
              {rel.unpaid > 0 && (
                <div
                  className="bg-rose-500"
                  style={{ width: (rel.unpaid / rel.due) * 100 + "%" }}
                  title={"Не оплачено: " + rel.unpaid}
                />
              )}
            </div>
            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-xl bg-emerald-50/70 px-2 py-2 dark:bg-emerald-950/40">
                <div className="font-bold text-emerald-700 dark:text-emerald-300">{rel.onTime}</div>
                <div className="muted">в срок</div>
              </div>
              <div className="rounded-xl bg-amber-50/70 px-2 py-2 dark:bg-amber-950/30">
                <div className="font-bold text-amber-700 dark:text-amber-300">{rel.late}</div>
                <div className="muted">с опозданием</div>
              </div>
              <div className="rounded-xl bg-rose-50/70 px-2 py-2 dark:bg-rose-950/30">
                <div className="font-bold text-rose-700 dark:text-rose-300">{rel.unpaid}</div>
                <div className="muted">не оплачено</div>
              </div>
            </div>
          </div>
        ) : (
          <p className="muted text-sm">История появится после первого наступившего взноса.</p>
        )}
      </section>

      {/* Client cabinet quick card */}
      <Card title="Кабинет клиента">
        <p className="muted mb-2.5 text-xs">
          Клиент открывает по ссылке свой график и оплаты без пароля. Не публикуйте ссылку открыто.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="max-w-full truncate rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs dark:bg-slate-800">
            {cabinet}
          </code>
          <CopyButton text={cabinet} />
          <a className="btn-sec btn-sm" target="_blank" rel="noreferrer" href={cabinet}>
            Открыть
          </a>
          <a
            className="btn-sec btn-sm"
            target="_blank"
            rel="noreferrer"
            href={waLink(c.phone, "Ваш график платежей: " + cabinet)}
          >
            WhatsApp
          </a>
        </div>
      </Card>
    </div>
  );

  const contractsTab = (
    <div className="space-y-3.5">
      <ListCard>
        <div className="flex items-center justify-between gap-2 px-4 py-3">
          <h2 className="text-sm font-semibold">Все договоры ({c.contracts.length})</h2>
          {canManage && (
            <Link href={"/contracts/new?clientId=" + c.id} className="btn btn-sm">
              + Новый договор
            </Link>
          )}
        </div>
        {states.length === 0 ? (
          <ListEmpty>Договоров пока нет</ListEmpty>
        ) : (
          <div>{states.map(contractRow)}</div>
        )}
      </ListCard>

      {guarantorOf.length > 0 && (
        <ListCard>
          <div className="px-4 py-3">
            <h2 className="text-sm font-semibold">Поручитель по договорам ({guarantorOf.length})</h2>
          </div>
          <div>
            {guarantorOf.map((g) => (
              <ListRowLink
                key={g.id}
                href={"/contracts/" + g.id}
                className="flex items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3 transition hover:bg-[#f4fbf7] dark:border-emerald-400/15 dark:hover:bg-emerald-950/35"
              >
                <div className="min-w-0">
                  <div className="font-semibold">{u.org.contractPrefix}{g.number}</div>
                  <div className="muted truncate text-xs">{g.client.fullName} · {g.productName}</div>
                </div>
                <svg viewBox="0 0 24 24" className="size-4 shrink-0 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                  <path d="m9 18 6-6-6-6" />
                </svg>
              </ListRowLink>
            ))}
          </div>
        </ListCard>
      )}
    </div>
  );

  const paymentsTab = (
    <div className="space-y-3.5">
      <ListCard>
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h2 className="text-sm font-semibold">Платежи ({allPayments.length})</h2>
            <p className="muted text-xs">
              Всего оплачено: <Money v={totalPaid} className="font-medium text-slate-700 dark:text-slate-200" />
            </p>
          </div>
          {payHref && (
            <Link href={payHref} className="btn btn-sm">
              + Принять оплату
            </Link>
          )}
        </div>
        {allPayments.length === 0 ? (
          <ListEmpty>Оплат пока нет</ListEmpty>
        ) : (
          <div>
            {allPayments.map((p) => (
              <ListRowLink
                key={p.id}
                href={"/payments/" + p.id + "/receipt"}
                className="flex items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3 transition hover:bg-[#f4fbf7] dark:border-emerald-400/15 dark:hover:bg-emerald-950/35"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{formatDate(p.date)}</span>
                    <span className="muted text-xs">· {p.contractNumber}</span>
                  </div>
                  <p className="muted truncate text-xs">
                    {PAYMENT_KIND_LABEL[p.kind]}
                    {p.cashbox?.name ? " · " + p.cashbox.name : ""}
                    {p.user?.name ? " · " + p.user.name : ""}
                  </p>
                  {p.note && <p className="muted truncate text-xs">{p.note}</p>}
                </div>
                <div className="flex shrink-0 items-center gap-2 text-right">
                  <div>
                    <Money v={p.amount} className="text-sm font-semibold text-emerald-700 dark:text-emerald-300" />
                    <div className="muted text-[11px]">квитанция</div>
                  </div>
                  <svg viewBox="0 0 24 24" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                    <path d="m9 18 6-6-6-6" />
                  </svg>
                </div>
              </ListRowLink>
            ))}
          </div>
        )}
      </ListCard>
    </div>
  );

  const fallbackWorkContract = debtWork.length === 0 ? activeSt[0]?.k ?? null : null;

  const workTab = (
    <div className="space-y-3.5">
      <Card title="Быстрая связь">
        <div className="flex flex-wrap gap-2">
          <a href={"tel:+" + c.phone} className="btn-sec btn-sm">
            Позвонить ({formatPhone(c.phone)})
          </a>
          <a href={waGreeting} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
            Написать в WhatsApp
          </a>
        </div>
      </Card>

      {debtWork.length > 0 && (
        <Card title="Просроченные договоры">
          <div className="space-y-3">
            {debtWork.map(({ k, s, ds }) => (
              <form
                key={k.id}
                action={addContact.bind(null, k.id)}
                className="space-y-2.5 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50"
              >
                <input type="hidden" name="back" value={"/clients/" + c.id + "?tab=work"} />
                <div className="flex flex-wrap items-center gap-2">
                  <Link href={"/contracts/" + k.id} className="link font-semibold">
                    {u.org.contractPrefix}{k.number}
                  </Link>
                  <Badge tone="red">
                    просрочено <Money v={s.overdueAmount} /> · {s.overdueDays} дн.
                  </Badge>
                  {ds.promised && ds.promise && (
                    <Badge tone="amber">обещал {formatDate(ds.promise.promiseDate)}</Badge>
                  )}
                  {ds.reason && (
                    <span className="text-xs text-amber-700 dark:text-amber-400">{ds.reason}</span>
                  )}
                </div>
                <div className="grid gap-2 sm:grid-cols-6">
                  <select name="type" defaultValue="CALL" className="input sm:col-span-2">
                    <option value="CALL">Звонок</option>
                    <option value="MESSAGE">Сообщение</option>
                    <option value="VISIT">Встреча</option>
                    <option value="PROMISE">Обещал оплатить</option>
                    <option value="NOTE">Заметка</option>
                  </select>
                  <input name="text" placeholder="Что сказал клиент" className="input sm:col-span-4" />
                  <input name="promiseDate" type="date" className="input sm:col-span-2" title="Дата обещанной оплаты" />
                  <input name="promiseAmount" inputMode="decimal" placeholder="Сумма обещания, ₽" className="input sm:col-span-2" />
                  <SubmitButton className="btn sm:col-span-2">Записать</SubmitButton>
                </div>
              </form>
            ))}
          </div>
        </Card>
      )}

      {fallbackWorkContract && (
        <Card title={"Записать контакт по договору " + u.org.contractPrefix + fallbackWorkContract.number}>
          <form action={addContact.bind(null, fallbackWorkContract.id)} className="grid gap-2 sm:grid-cols-6">
            <input type="hidden" name="back" value={"/clients/" + c.id + "?tab=work"} />
            <select name="type" defaultValue="CALL" className="input sm:col-span-2">
              <option value="CALL">Звонок</option>
              <option value="MESSAGE">Сообщение</option>
              <option value="VISIT">Встреча</option>
              <option value="PROMISE">Обещал оплатить</option>
              <option value="NOTE">Заметка</option>
            </select>
            <input name="text" placeholder="Комментарий или результат звонка" className="input sm:col-span-4" />
            <input name="promiseDate" type="date" className="input sm:col-span-2" title="Дата обещанной оплаты" />
            <input name="promiseAmount" inputMode="decimal" placeholder="Сумма обещания, ₽" className="input sm:col-span-2" />
            <SubmitButton className="btn sm:col-span-2">Записать</SubmitButton>
          </form>
        </Card>
      )}

      <Card title="История контактов">
        {contacts.length === 0 ? (
          <Empty>Контактов и заметок пока нет</Empty>
        ) : (
          <ul className="space-y-2">
            {contacts.map((t) => (
              <li key={t.id} className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/50">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={t.type === "PROMISE" ? "amber" : "slate"}>
                    {u.org.contractPrefix}{t.number}
                  </Badge>
                  <span className="muted">
                    {formatDateTime(t.createdAt)} · {t.user?.name ?? "—"}
                  </span>
                </div>
                <p className="mt-1">
                  {t.type === "PROMISE" && t.promiseDate
                    ? "Обещал " +
                      formatDate(t.promiseDate) +
                      (t.promiseAmount ? " · " + formatRub(t.promiseAmount) : "") +
                      ". "
                    : ""}
                  {t.text}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );

  const clientPhotos = c.photos.map((p) => ({
    id: p.id,
    category: p.category,
    label: p.label,
    mimeType: p.mimeType,
    sizeBytes: p.sizeBytes,
    createdAt: p.createdAt.toISOString(),
    url: "/api/photos/client/" + p.id,
  }));

  const dataTab = (
    <div className="space-y-3.5">
      <PhotoGallery kind="client" entityId={c.id} initialPhotos={clientPhotos} canEdit={canManage} />
      <Card
        title="Данные клиента"
        actions={
          canManage ? (
            <Modal trigger="Изменить" title="Карточка клиента" triggerClass="btn-sec btn-sm">
              <ClientForm action={update} client={c} managers={managers} />
            </Modal>
          ) : undefined
        }
      >
        <dl className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/15">
          {[
            ["Телефон", formatPhone(c.phone)],
            ["Доп. телефон", c.phone2 ? formatPhone(c.phone2) : "—"],
            ...(c.email ? [["Почта", c.email]] : []),
            ["Дата рождения", formatDate(c.birthDate)],
            ["Паспорт", c.passport ?? "—"],
            ["Выдан", c.passportIssued ?? "—"],
            ...(c.passportIssuedAt ? [["Дата выдачи паспорта", formatDate(c.passportIssuedAt)]] : []),
            ["Адрес", c.address ?? "—"],
            ["Место работы", c.workplace ?? "—"],
            ...(c.monthlyIncome ? [["Ежемес. доход", formatRub(c.monthlyIncome)]] : []),
            ...(c.telegramUsername ? [["Telegram", c.telegramUsername.startsWith("@") ? c.telegramUsername : "@" + c.telegramUsername]] : []),
            ...(c.whatsappPhone ? [["WhatsApp", formatPhone(c.whatsappPhone)]] : []),
            ["Поручитель / родственник", c.guarantor ?? "—"],
            ["Менеджер", c.manager?.name ?? "—"],
            ["Заметки", c.notes ?? "—"],
          ].map(([k, v]) => (
            <div key={k} className="py-2.5 first:pt-0 last:pb-0">
              <dt className="muted text-xs">{k}</dt>
              <dd className="mt-0.5 whitespace-pre-wrap">{v}</dd>
            </div>
          ))}
        </dl>
      </Card>

      <Card title="Кабинет клиента">
        <p className="muted mb-2.5 text-xs">
          Клиент открывает по ссылке свой график и оплаты без пароля. Не публикуйте ссылку открыто.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="max-w-full truncate rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs dark:bg-slate-800">
            {cabinet}
          </code>
          <CopyButton text={cabinet} />
          <a className="btn-sec btn-sm" target="_blank" rel="noreferrer" href={cabinet}>
            Открыть
          </a>
          <a
            className="btn-sec btn-sm"
            target="_blank"
            rel="noreferrer"
            href={waLink(c.phone, "Ваш график платежей: " + cabinet)}
          >
            Отправить в WhatsApp
          </a>
        </div>
      </Card>

      {(canManage || (canDelete(u) && c.contracts.length === 0)) && (
        <Card title="Управление">
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Link href={blacklistHref} className="btn-sec btn-sm">
                {hits.length > 0 ? "Проверить в чёрном списке" : "В чёрный список"}
              </Link>
            )}
            {canDelete(u) && c.contracts.length === 0 && (
              <form action={del}>
                <SubmitButton className="btn-danger btn-sm" confirm="Удалить клиента?">
                  Удалить клиента
                </SubmitButton>
              </form>
            )}
          </div>
        </Card>
      )}
    </div>
  );

  return (
    <div>
      <RecordRecent href={"/clients/" + c.id} title={c.fullName} subtitle={formatPhone(c.phone)} kind="client" />
      <Flash ok={sp.ok} err={sp.err} />
      <BlacklistAlert hits={hits} />
      <ClientDetailView
        initialTab={sp.tab}
        clientId={c.id}
        fullName={c.fullName}
        phoneFormatted={formatPhone(c.phone)}
        phoneRaw={c.phone}
        age={age}
        createdLabel={formatDate(c.createdAt)}
        managerName={c.manager?.name}
        blacklisted={hits.length > 0}
        cabinetUrl={cabinet}
        waGreetingUrl={waGreeting}
        payHref={payHref}
        canManage={canManage}
        blacklistHref={blacklistHref}
        counts={{
          contracts: c.contracts.length,
          payments: allPayments.length,
          work: debtWork.length > 0 ? debtWork.length : contacts.length,
        }}
        overview={overviewTab}
        contracts={contractsTab}
        payments={paymentsTab}
        work={workTab}
        data={dataTab}
      />
    </div>
  );
}
