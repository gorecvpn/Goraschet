import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import {
  adminDeleteApiKey,
  adminDeleteWebhook,
  adminResolveMessage,
  adminRevokeApiKey,
  adminToggleWebhook,
} from "../../actions";
import { formatDate, formatDateTime, startOfMonth, todayDate } from "@/lib/dates";
import { formatBp, formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";

export const metadata = { title: "База и финансы" };

type TabKey = "payments" | "clients" | "investors" | "cashboxes" | "suppliers" | "messages";
const TABS: [TabKey, string][] = [
  ["payments", "Оплаты и просрочки"],
  ["clients", "Клиенты"],
  ["investors", "Инвесторы"],
  ["cashboxes", "Кассы"],
  ["suppliers", "Поставщики и товары"],
  ["messages", "Обращения и API"],
];

export default async function AdminEntitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "entities.read")) {
    return <AdminForbidden role={admin.role} section="База и финансы" />;
  }

  const tab: TabKey = TABS.some(([k]) => k === sp.tab) ? (sp.tab as TabKey) : "payments";
  const q = (sp.q ?? "").trim();
  const digits = q.replace(/\D/g, "");
  const today = todayDate();
  const monthStart = startOfMonth(today);

  const [
    clientsCount,
    investorsCount,
    cashboxesCount,
    cashSumAgg,
    suppliersCount,
    productsCount,
    paymentsTotalAgg,
    paymentsMonthAgg,
    unreadMessagesCount,
  ] = await Promise.all([
    prisma.client.count(),
    prisma.investor.count({ where: { archived: false } }),
    prisma.cashbox.count({ where: { archived: false } }),
    prisma.cashTransaction.aggregate({ _sum: { amount: true } }),
    prisma.supplier.count({ where: { archived: false } }),
    prisma.product.count({ where: { active: true } }),
    prisma.payment.aggregate({ _count: { id: true }, _sum: { amount: true } }),
    prisma.payment.aggregate({ where: { date: { gte: monthStart } }, _count: { id: true }, _sum: { amount: true } }),
    prisma.clientMessage.count({ where: { fromClient: true, readAt: null } }),
  ]);

  // Tab-specific queries
  const [overdueSchedule, recentPayments] =
    tab === "payments"
      ? await Promise.all([
          prisma.scheduleItem.findMany({
            where: { dueDate: { lt: today }, contract: { status: "ACTIVE" } },
            select: {
              amount: true,
              paidAmount: true,
              dueDate: true,
              contract: {
                select: {
                  number: true,
                  org: { select: { id: true, name: true, contractPrefix: true } },
                  client: { select: { fullName: true, phone: true } },
                },
              },
            },
            orderBy: { dueDate: "asc" },
          }),
          prisma.payment.findMany({
            where: q
              ? {
                  OR: [
                    { org: { name: { contains: q, mode: "insensitive" } } },
                    { contract: { client: { fullName: { contains: q, mode: "insensitive" } } } },
                    { contract: { client: { phone: { contains: digits || q } } } },
                  ],
                }
              : {},
            include: {
              org: { select: { id: true, name: true, contractPrefix: true } },
              contract: { select: { number: true, client: { select: { fullName: true } } } },
              cashbox: { select: { name: true } },
            },
            orderBy: [{ date: "desc" }, { createdAt: "desc" }],
            take: 80,
          }),
        ])
      : [[], []];

  const overdueReal = overdueSchedule
    .map((it) => ({ ...it, debt: it.amount - it.paidAmount }))
    .filter((it) => it.debt > 0);
  const overdueTotalSum = overdueReal.reduce((a, b) => a + b.debt, 0);

  // Aggregate overdue by company
  const overdueByOrgMap = new Map<string, { id: string; name: string; count: number; sum: number }>();
  for (const it of overdueReal) {
    const o = it.contract.org;
    const prev = overdueByOrgMap.get(o.id) ?? { id: o.id, name: o.name, count: 0, sum: 0 };
    prev.count += 1;
    prev.sum += it.debt;
    overdueByOrgMap.set(o.id, prev);
  }
  const topOverdueOrgs = [...overdueByOrgMap.values()].sort((a, b) => b.sum - a.sum).slice(0, 10);

  const clients =
    tab === "clients"
      ? await prisma.client.findMany({
          where: q
            ? {
                OR: [
                  { fullName: { contains: q, mode: "insensitive" } },
                  { phone: { contains: digits || q } },
                  { org: { name: { contains: q, mode: "insensitive" } } },
                ],
              }
            : {},
          include: {
            org: { select: { id: true, name: true } },
            _count: { select: { contracts: true, messages: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : [];

  const investors =
    tab === "investors"
      ? await prisma.investor.findMany({
          where: q
            ? {
                OR: [
                  { name: { contains: q, mode: "insensitive" } },
                  { org: { name: { contains: q, mode: "insensitive" } } },
                ],
              }
            : {},
          include: {
            org: { select: { id: true, name: true, investorMode: true } },
            fundings: { select: { amount: true } },
            _count: { select: { contracts: true, cashTxs: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : [];

  const [cashboxes, cashboxSums] =
    tab === "cashboxes"
      ? await Promise.all([
          prisma.cashbox.findMany({
            where: q
              ? {
                  OR: [
                    { name: { contains: q, mode: "insensitive" } },
                    { org: { name: { contains: q, mode: "insensitive" } } },
                  ],
                }
              : {},
            include: {
              org: { select: { id: true, name: true } },
              responsible: { select: { name: true } },
              _count: { select: { txs: true, payments: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
          prisma.cashTransaction.groupBy({ by: ["cashboxId"], _sum: { amount: true } }),
        ])
      : [[], []];
  const cashboxBal = new Map(cashboxSums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));

  const [suppliers, products] =
    tab === "suppliers"
      ? await Promise.all([
          prisma.supplier.findMany({
            where: q
              ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { org: { name: { contains: q, mode: "insensitive" } } }] }
              : {},
            include: {
              org: { select: { id: true, name: true } },
              _count: { select: { contracts: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 60,
          }),
          prisma.product.findMany({
            where: q
              ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { org: { name: { contains: q, mode: "insensitive" } } }] }
              : {},
            include: { org: { select: { id: true, name: true } } },
            orderBy: { createdAt: "desc" },
            take: 60,
          }),
        ])
      : [[], []];

  const [messages, apiKeysCount, webhooksCount, remindersCount] =
    tab === "messages"
      ? await Promise.all([
          prisma.clientMessage.findMany({
            include: {
              org: { select: { id: true, name: true } },
              client: { select: { fullName: true, phone: true } },
            },
            orderBy: { createdAt: "desc" },
            take: 50,
          }),
          prisma.apiKey.count({ where: { revokedAt: null } }),
          prisma.webhook.count({ where: { active: true } }),
          prisma.reminder.count(),
        ])
      : [[], 0, 0, 0];

  const [apiKeys, webhooks] =
    tab === "messages"
      ? await Promise.all([
          prisma.apiKey.findMany({
            include: { org: { select: { id: true, name: true } }, _count: { select: { applications: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
          prisma.webhook.findMany({
            include: { org: { select: { id: true, name: true } }, _count: { select: { deliveries: true } } },
            orderBy: { createdAt: "desc" },
            take: 100,
          }),
        ])
      : [[], []];

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="База и финансы платформы"
        subtitle="Сквозные данные всех компаний: оплаты и просрочки, клиенты, инвесторы, кассы, поставщики, товары и обращения"
        actions={
          <form className="flex gap-2">
            <input type="hidden" name="tab" value={tab} />
            <input name="q" defaultValue={q} placeholder="Поиск по разделу..." className="input" />
            <button className="btn-sec">Найти</button>
          </form>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Оплат за всё время"
          value={formatRub(paymentsTotalAgg._sum.amount ?? 0)}
          hint={"В этом мес.: " + formatRub(paymentsMonthAgg._sum.amount ?? 0) + " (" + paymentsMonthAgg._count.id + ")"}
          tone="good"
          accent="mint"
        />
        <Stat
          label="Остаток в кассах"
          value={formatRub(cashSumAgg._sum.amount ?? 0)}
          hint={"Активных касс: " + cashboxesCount}
          accent="sky"
        />
        <Stat
          label="Клиенты и инвесторы"
          value={clientsCount + " / " + investorsCount}
          hint="Клиентов / активных инвесторов"
          accent="lavender"
        />
        <Stat
          label="Товары и поставщики"
          value={productsCount + " / " + suppliersCount}
          hint={"Новых обращений: " + unreadMessagesCount}
          accent="peach"
        />
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {TABS.map(([k, label]) => (
          <Link
            key={k}
            href={"/admin/entities?tab=" + k}
            className={
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition " +
              (tab === k
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            {label}
          </Link>
        ))}
      </div>

      {tab === "payments" && (
        <div className="space-y-5">
          <div className="grid gap-4 lg:grid-cols-2">
            <Card title={"Просрочка по компаниям (всего " + formatRub(overdueTotalSum) + ")"}>
              {topOverdueOrgs.length === 0 ? (
                <Empty>Просроченных платежей по активным договорам нет</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <th>Компания</th>
                      <th>Просроченных позиций</th>
                      <th>Сумма просрочки</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topOverdueOrgs.map((o) => (
                      <tr key={o.id}>
                        <td>
                          <Link href={"/admin/companies/" + o.id} className="font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                            {o.name}
                          </Link>
                        </td>
                        <td className="tabular-nums">{o.count}</td>
                        <td>
                          <Money v={o.sum} className="font-semibold text-rose-600 dark:text-rose-400" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>

            <Card title={"Ближайшие просрочки (" + overdueReal.length + ")"}>
              {overdueReal.length === 0 ? (
                <Empty>Просрочек нет</Empty>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <th>Срок</th>
                      <th>Клиент / компания</th>
                      <th>Долг</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overdueReal.slice(0, 15).map((it, idx) => (
                      <tr key={idx}>
                        <td className="text-xs text-rose-600 dark:text-rose-400">{formatDate(it.dueDate)}</td>
                        <td className="text-xs">
                          <div className="font-semibold">{it.contract.client.fullName}</div>
                          <div className="muted">
                            {it.contract.org.name} · {it.contract.org.contractPrefix + it.contract.number}
                          </div>
                        </td>
                        <td>
                          <Money v={it.debt} className="font-semibold text-rose-600 dark:text-rose-400" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>

          <Card title={"Последние оплаты (" + recentPayments.length + ")"}>
            {recentPayments.length === 0 ? (
              <Empty>Оплат не найдено</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Дата</th>
                    <th>Компания</th>
                    <th>Договор и клиент</th>
                    <th>Касса</th>
                    <th>Сумма</th>
                  </tr>
                </thead>
                <tbody>
                  {recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="text-xs">{formatDate(p.date)}</td>
                      <td>
                        <Link href={"/admin/companies/" + p.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                          {p.org.name}
                        </Link>
                      </td>
                      <td className="text-xs">
                        <span className="font-mono font-semibold">{p.org.contractPrefix + p.contract.number}</span> · {p.contract.client.fullName}
                      </td>
                      <td className="muted text-xs">{p.cashbox?.name ?? "—"}</td>
                      <td>
                        <Money v={p.amount} className="font-semibold text-[#148f47] dark:text-emerald-400" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === "clients" && (
        <Card title={"Клиенты (последние " + clients.length + " из " + clientsCount + ")"}>
          {clients.length === 0 ? (
            <Empty>Клиенты не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Клиент</th>
                  <th>Телефон</th>
                  <th>Компания</th>
                  <th>Договоров</th>
                  <th>Добавлен</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((cl) => (
                  <tr key={cl.id}>
                    <td className="font-semibold">{cl.fullName}</td>
                    <td className="text-xs">{formatPhone(cl.phone)}</td>
                    <td>
                      <Link href={"/admin/companies/" + cl.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                        {cl.org.name}
                      </Link>
                    </td>
                    <td className="tabular-nums text-xs">{cl._count.contracts}</td>
                    <td className="muted text-xs">{formatDate(cl.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "investors" && (
        <Card title={"Инвесторы (" + investors.length + ")"}>
          {investors.length === 0 ? (
            <Empty>Инвесторы не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Инвестор</th>
                  <th>Компания</th>
                  <th>Доля прибыли</th>
                  <th>Вложено в договоры</th>
                  <th>Статус</th>
                </tr>
              </thead>
              <tbody>
                {investors.map((inv) => {
                  const funded = inv.fundings.reduce((a, b) => a + b.amount, 0);
                  return (
                    <tr key={inv.id}>
                      <td>
                        <div className="font-semibold">{inv.name}</div>
                        <div className="muted text-xs">{inv.phone ? formatPhone(inv.phone) : "—"}</div>
                      </td>
                      <td>
                        <Link href={"/admin/companies/" + inv.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                          {inv.org.name}
                        </Link>
                        <div className="muted text-[11px]">Режим: {inv.org.investorMode}</div>
                      </td>
                      <td className="text-xs">{formatBp(inv.profitShareBp)}</td>
                      <td className="text-xs">
                        <Money v={funded} className="font-semibold" />
                        <div className="muted">{inv.fundings.length + inv._count.contracts} дог. · {inv._count.cashTxs} опер.</div>
                      </td>
                      <td>
                        {inv.archived ? (
                          <Badge tone="slate">Архив</Badge>
                        ) : inv.paused ? (
                          <Badge tone="amber">Пауза</Badge>
                        ) : (
                          <Badge tone="green">Активен</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "cashboxes" && (
        <Card title={"Кассы (" + cashboxes.length + ")"}>
          {cashboxes.length === 0 ? (
            <Empty>Кассы не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Касса</th>
                  <th>Компания</th>
                  <th>Ответственный</th>
                  <th>Операций</th>
                  <th>Остаток</th>
                </tr>
              </thead>
              <tbody>
                {cashboxes.map((cb) => (
                  <tr key={cb.id}>
                    <td className="font-semibold">
                      {cb.name} {cb.archived && <Badge tone="slate">Архив</Badge>}
                    </td>
                    <td>
                      <Link href={"/admin/companies/" + cb.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                        {cb.org.name}
                      </Link>
                    </td>
                    <td className="muted text-xs">{cb.responsible?.name ?? "—"}</td>
                    <td className="tabular-nums text-xs">{cb._count.txs}</td>
                    <td>
                      <Money v={cashboxBal.get(cb.id) ?? 0} className="font-semibold" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      )}

      {tab === "suppliers" && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title={"Поставщики (" + suppliers.length + ")"}>
            {suppliers.length === 0 ? (
              <Empty>Поставщиков нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Поставщик</th>
                    <th>Компания</th>
                    <th>Договоров</th>
                  </tr>
                </thead>
                <tbody>
                  {suppliers.map((s) => (
                    <tr key={s.id}>
                      <td>
                        <div className="font-semibold">{s.name}</div>
                        <div className="muted text-xs">{s.phone ? formatPhone(s.phone) : "—"}</div>
                      </td>
                      <td>
                        <Link href={"/admin/companies/" + s.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                          {s.org.name}
                        </Link>
                      </td>
                      <td className="tabular-nums text-xs">{s._count.contracts}</td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title={"Товары и витрина (" + products.length + ")"}>
            {products.length === 0 ? (
              <Empty>Товаров нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Товар</th>
                    <th>Компания</th>
                    <th>Цена</th>
                    <th>Витрина</th>
                  </tr>
                </thead>
                <tbody>
                  {products.map((pr) => (
                    <tr key={pr.id}>
                      <td className="text-xs font-semibold">{pr.name}</td>
                      <td>
                        <Link href={"/admin/companies/" + pr.org.id} className="text-xs text-[#116b35] hover:underline dark:text-emerald-300">
                          {pr.org.name}
                        </Link>
                      </td>
                      <td><Money v={pr.price} className="font-semibold" /></td>
                      <td>
                        <Badge tone={pr.inStorefront && pr.active ? "green" : "slate"}>
                          {pr.inStorefront && pr.active ? "На витрине" : "Скрыт"}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === "messages" && (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Активных API-ключей" value={apiKeysCount} />
            <Stat label="Активных вебхуков" value={webhooksCount} />
            <Stat label="Напоминаний в журнале" value={remindersCount} />
          </div>
          <Card title={"Обращения клиентов (" + messages.length + ")"}>
            {messages.length === 0 ? (
              <Empty>Сообщений клиентов пока нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Время</th>
                    <th>Компания</th>
                    <th>Клиент</th>
                    <th>Сообщение</th>
                    <th>Статус</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {messages.map((m) => (
                    <tr key={m.id}>
                      <td className="muted text-xs">{formatDateTime(m.createdAt)}</td>
                      <td>
                        <Link href={"/admin/companies/" + m.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                          {m.org.name}
                        </Link>
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold">{m.client.fullName}</div>
                        <div className="muted">{formatPhone(m.client.phone)}</div>
                      </td>
                      <td className="max-w-sm truncate text-xs">{m.text}</td>
                      <td>
                        {m.fromClient ? (
                          m.readAt ? <Badge tone="slate">Прочитано</Badge> : <Badge tone="amber">Новое</Badge>
                        ) : (
                          <Badge tone="blue">Ответ</Badge>
                        )}
                      </td>
                      <td className="text-right">
                        {m.fromClient && !m.readAt && (
                          <form action={adminResolveMessage.bind(null, m.id)}>
                            <SubmitButton className="btn-sec btn-sm">Решено</SubmitButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title={"API-ключи компаний (" + apiKeys.length + ")"}>
            {apiKeys.length === 0 ? (
              <Empty>API-ключей пока нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Создан</th>
                    <th>Компания</th>
                    <th>Название / префикс</th>
                    <th>Права</th>
                    <th>Заявок</th>
                    <th>Последнее использование</th>
                    <th>Статус</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {apiKeys.map((k) => {
                    const expired = !!k.expiresAt && k.expiresAt < new Date();
                    return (
                      <tr key={k.id}>
                        <td className="muted text-xs">{formatDate(k.createdAt)}</td>
                        <td>
                          <Link href={"/admin/companies/" + k.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                            {k.org.name}
                          </Link>
                        </td>
                        <td className="text-xs">
                          <div className="font-semibold">{k.name}</div>
                          <div className="muted font-mono">{k.prefix}…</div>
                        </td>
                        <td className="text-xs">{k.scopes.join(", ") || "—"}</td>
                        <td className="tabular-nums text-xs">{k._count.applications}</td>
                        <td className="muted text-xs">{k.lastUsedAt ? formatDateTime(k.lastUsedAt) : "—"}</td>
                        <td>
                          {k.revokedAt ? (
                            <Badge tone="red">Отозван</Badge>
                          ) : expired ? (
                            <Badge tone="amber">Истёк</Badge>
                          ) : (
                            <Badge tone="green">Активен</Badge>
                          )}
                        </td>
                        <td className="text-right">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {!k.revokedAt && (
                              <form action={adminRevokeApiKey.bind(null, k.id)}>
                                <SubmitButton className="btn-sec btn-sm" confirm={"Отозвать API-ключ «" + k.name + "» компании " + k.org.name + "?"}>
                                  Отозвать
                                </SubmitButton>
                              </form>
                            )}
                            <form action={adminDeleteApiKey.bind(null, k.id)}>
                              <SubmitButton className="btn-danger btn-sm" confirm={"Удалить API-ключ «" + k.name + "»? Интеграции, использующие его, перестанут работать."}>
                                Удалить
                              </SubmitButton>
                            </form>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title={"Вебхуки компаний (" + webhooks.length + ")"}>
            {webhooks.length === 0 ? (
              <Empty>Вебхуков пока нет</Empty>
            ) : (
              <Table>
                <thead>
                  <tr>
                    <th>Создан</th>
                    <th>Компания</th>
                    <th>Адрес</th>
                    <th>Доставок</th>
                    <th>Статус</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {webhooks.map((w) => (
                    <tr key={w.id}>
                      <td className="muted text-xs">{formatDate(w.createdAt)}</td>
                      <td>
                        <Link href={"/admin/companies/" + w.org.id} className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300">
                          {w.org.name}
                        </Link>
                      </td>
                      <td className="max-w-xs truncate font-mono text-xs">{w.url}</td>
                      <td className="tabular-nums text-xs">{w._count.deliveries}</td>
                      <td>{w.active ? <Badge tone="green">Активен</Badge> : <Badge tone="slate">Отключён</Badge>}</td>
                      <td className="text-right">
                        <div className="flex flex-wrap justify-end gap-1.5">
                          <form action={adminToggleWebhook.bind(null, w.id, !w.active)}>
                            <SubmitButton className="btn-sec btn-sm">{w.active ? "Отключить" : "Включить"}</SubmitButton>
                          </form>
                          <form action={adminDeleteWebhook.bind(null, w.id)}>
                            <SubmitButton className="btn-danger btn-sm" confirm={"Удалить вебхук " + w.url + " компании " + w.org.name + "?"}>
                              Удалить
                            </SubmitButton>
                          </form>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
