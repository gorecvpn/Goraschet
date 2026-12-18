import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { adminDeleteApplication, adminSetApplicationStatus, adminSetContractStatus } from "../../actions";
import { formatDate, todayDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { APP_STATUS_LABEL } from "@/lib/applications";

const APP_STATUS_TONE: Record<ApplicationStatus, "slate" | "green" | "red" | "amber" | "blue"> = {
  NEW: "blue",
  IN_REVIEW: "amber",
  NEEDS_INFO: "amber",
  APPROVED: "green",
  CONTRACTED: "green",
  REJECTED: "red",
  CANCELLED: "slate",
};
import type { ApplicationStatus, ContractStatus } from "@prisma/client";

export const metadata = { title: "Договоры и заявки" };

const CONTRACT_LABEL: Record<ContractStatus, string> = {
  ACTIVE: "Активен",
  CLOSED: "Закрыт",
  CANCELLED: "Отменён",
};

const CONTRACT_TONE: Record<ContractStatus, "green" | "blue" | "red"> = {
  ACTIVE: "green",
  CLOSED: "blue",
  CANCELLED: "red",
};

export default async function AdminContractsPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "contracts.read")) {
    return <AdminForbidden role={admin.role} section="Договоры и заявки" />;
  }

  const view = sp.view === "applications" ? "applications" : "contracts";
  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";
  const today = todayDate();

  const [contractGroups, totalPaymentsAgg, overdueItems, appGroups] = await Promise.all([
    prisma.contract.groupBy({
      by: ["status"],
      _count: { id: true },
      _sum: { total: true, downPayment: true, payoffDiscount: true },
    }),
    prisma.payment.aggregate({ _sum: { amount: true } }),
    prisma.scheduleItem.findMany({
      where: { dueDate: { lt: today }, contract: { status: "ACTIVE" } },
      select: { amount: true, paidAmount: true },
    }),
    prisma.application.groupBy({ by: ["status"], _count: { id: true } }),
  ]);

  const totalContracts = contractGroups.reduce((a, b) => a + b._count.id, 0);
  const activeCount = contractGroups.find((g) => g.status === "ACTIVE")?._count.id ?? 0;
  const closedCount = contractGroups.find((g) => g.status === "CLOSED")?._count.id ?? 0;
  const cancelledCount = contractGroups.find((g) => g.status === "CANCELLED")?._count.id ?? 0;
  const nonCancelledSum = contractGroups
    .filter((g) => g.status !== "CANCELLED")
    .reduce((a, b) => a + (b._sum.total ?? 0), 0);
  const downPaymentsSum = contractGroups
    .filter((g) => g.status !== "CANCELLED")
    .reduce((a, b) => a + (b._sum.downPayment ?? 0), 0);
  const discountsSum = contractGroups
    .filter((g) => g.status !== "CANCELLED")
    .reduce((a, b) => a + (b._sum.payoffDiscount ?? 0), 0);
  const paidTotal = (totalPaymentsAgg._sum.amount ?? 0) + downPaymentsSum;
  const remainingTotal = Math.max(0, nonCancelledSum - discountsSum - paidTotal);
  const overdueAmount = overdueItems.reduce((a, it) => a + Math.max(0, it.amount - it.paidAmount), 0);
  const totalApps = appGroups.reduce((a, b) => a + b._count.id, 0);

  const numQuery = Number.parseInt(q.replace(/\D/g, ""), 10);
  const contractsBack =
    "/admin/contracts?" + new URLSearchParams({ ...(f !== "all" ? { f } : {}), ...(q ? { q } : {}) }).toString().replace(/\?$/, "");
  const appsBack =
    "/admin/contracts?" +
    new URLSearchParams({ view: "applications", ...(f !== "all" ? { f } : {}), ...(q ? { q } : {}) }).toString();

  const contracts =
    view === "contracts"
      ? await prisma.contract.findMany({
          where: {
            ...(f !== "all" && ["ACTIVE", "CLOSED", "CANCELLED"].includes(f) ? { status: f as ContractStatus } : {}),
            ...(q
              ? {
                  OR: [
                    ...(Number.isFinite(numQuery) ? [{ number: numQuery }] : []),
                    { productName: { contains: q, mode: "insensitive" } },
                    { client: { fullName: { contains: q, mode: "insensitive" } } },
                    { client: { phone: { contains: q.replace(/\D/g, "") || q } } },
                    { org: { name: { contains: q, mode: "insensitive" } } },
                  ],
                }
              : {}),
          },
          include: {
            org: { select: { id: true, name: true, contractPrefix: true } },
            client: { select: { fullName: true, phone: true } },
            payments: { select: { amount: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : [];

  const applications =
    view === "applications"
      ? await prisma.application.findMany({
          where: {
            ...(f !== "all" ? { status: f as ApplicationStatus } : {}),
            ...(q
              ? {
                  OR: [
                    { fullName: { contains: q, mode: "insensitive" } },
                    { phone: { contains: q.replace(/\D/g, "") || q } },
                    { productName: { contains: q, mode: "insensitive" } },
                    { org: { name: { contains: q, mode: "insensitive" } } },
                  ],
                }
              : {}),
          },
          include: {
            org: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : [];

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Договоры и заявки"
        subtitle="Сквозной реестр всех договоров рассрочки и заявок по всем компаниям платформы"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/contracts" className="btn-sec btn-sm">
              Скачать CSV договоров
            </a>
            <form className="flex gap-2">
              <input type="hidden" name="view" value={view} />
              {f !== "all" && <input type="hidden" name="f" value={f} />}
              <input name="q" defaultValue={q} placeholder="№, клиент, товар, компания..." className="input" />
              <button className="btn-sec">Найти</button>
            </form>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat
          label="Всего договоров"
          value={totalContracts}
          hint={"Активных: " + activeCount + " · Закрытых: " + closedCount + " · Отм.: " + cancelledCount}
          accent="mint"
        />
        <Stat label="Общая сумма портфеля" value={formatRub(nonCancelledSum)} accent="sky" />
        <Stat label="Оплачено всего" value={formatRub(paidTotal)} hint={"Остаток: " + formatRub(remainingTotal)} tone="good" accent="lavender" />
        <Stat
          label="Просрочено по графику"
          value={formatRub(overdueAmount)}
          hint={"Заявок всего: " + totalApps}
          tone={overdueAmount > 0 ? "bad" : "good"}
          accent="peach"
        />
      </div>

      {/* View Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          <Link
            href="/admin/contracts?view=contracts"
            className={
              "rounded-full px-4 py-2 text-xs font-semibold transition " +
              (view === "contracts"
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            Договоры ({totalContracts})
          </Link>
          <Link
            href="/admin/contracts?view=applications"
            className={
              "rounded-full px-4 py-2 text-xs font-semibold transition " +
              (view === "applications"
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            Заявки ({totalApps})
          </Link>
        </div>

        {view === "contracts" ? (
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Все"],
                ["ACTIVE", "Активные"],
                ["CLOSED", "Закрытые"],
                ["CANCELLED", "Отменённые"],
              ] as const
            ).map(([k, label]) => (
              <Link
                key={k}
                href={"/admin/contracts?view=contracts&f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
                className={
                  "rounded-full px-3 py-1 text-xs font-semibold transition " +
                  (f === k
                    ? "bg-emerald-600 text-white"
                    : "bg-white/75 text-[#355245] hover:bg-white dark:bg-emerald-950/40 dark:text-emerald-200/75")
                }
              >
                {label}
              </Link>
            ))}
          </div>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            <Link
              href={"/admin/contracts?view=applications" + (q ? "&q=" + encodeURIComponent(q) : "")}
              className={
                "rounded-full px-3 py-1 text-xs font-semibold transition " +
                (f === "all"
                  ? "bg-emerald-600 text-white"
                  : "bg-white/75 text-[#355245] hover:bg-white dark:bg-emerald-950/40 dark:text-emerald-200/75")
              }
            >
              Все
            </Link>
            {(["NEW", "IN_REVIEW", "APPROVED", "CONTRACTED", "REJECTED", "CANCELLED"] as ApplicationStatus[]).map((st) => (
              <Link
                key={st}
                href={"/admin/contracts?view=applications&f=" + st + (q ? "&q=" + encodeURIComponent(q) : "")}
                className={
                  "rounded-full px-3 py-1 text-xs font-semibold transition " +
                  (f === st
                    ? "bg-emerald-600 text-white"
                    : "bg-white/75 text-[#355245] hover:bg-white dark:bg-emerald-950/40 dark:text-emerald-200/75")
                }
              >
                {APP_STATUS_LABEL[st]}
              </Link>
            ))}
          </div>
        )}
      </div>

      {view === "contracts" ? (
        <Card title={"Договоры (последние " + contracts.length + ")"}>
          {contracts.length === 0 ? (
            <Empty>Договоры не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>№ и дата</th>
                  <th>Компания</th>
                  <th>Клиент</th>
                  <th>Товар</th>
                  <th>Сумма</th>
                  <th>Оплачено / Остаток</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {contracts.map((c) => {
                  const paid = c.payments.reduce((a, b) => a + b.amount, 0) + c.downPayment;
                  const left = Math.max(0, c.total - c.payoffDiscount - paid);
                  return (
                    <tr key={c.id}>
                      <td>
                        <div className="font-mono text-xs font-bold">{c.org.contractPrefix + c.number}</div>
                        <div className="muted text-[11px]">{formatDate(c.startDate)}</div>
                      </td>
                      <td>
                        <Link
                          href={"/admin/companies/" + c.org.id}
                          className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                        >
                          {c.org.name}
                        </Link>
                      </td>
                      <td className="text-xs">
                        <div className="font-semibold">{c.client.fullName}</div>
                        <div className="muted">{formatPhone(c.client.phone)}</div>
                      </td>
                      <td className="text-xs">
                        <div className="font-medium">{c.productName}</div>
                        <div className="muted">{c.termMonths} мес.</div>
                      </td>
                      <td>
                        <Money v={c.total} className="font-semibold" />
                      </td>
                      <td className="text-xs">
                        <div className="text-[#148f47] dark:text-emerald-400">
                          <Money v={paid} />
                        </div>
                        <div className="muted">
                          ост. <Money v={left} />
                        </div>
                      </td>
                      <td>
                        <Badge tone={CONTRACT_TONE[c.status]}>{CONTRACT_LABEL[c.status]}</Badge>
                      </td>
                      <td className="text-right">
                        <Modal
                          trigger="Управление"
                          title={"Договор " + c.org.contractPrefix + c.number + " · " + c.org.name}
                          triggerClass="btn-sec btn-sm"
                        >
                          <div className="space-y-3 text-xs">
                            <div className="muted">
                              Клиент: <span className="font-semibold">{c.client.fullName}</span> · Текущий статус:{" "}
                              <span className="font-semibold">{CONTRACT_LABEL[c.status]}</span>
                            </div>
                            {c.status !== "CLOSED" && (
                              <form action={adminSetContractStatus.bind(null, c.id, "CLOSED")} className="space-y-2 rounded-2xl border border-[#0f2d1e]/10 p-3 dark:border-emerald-400/15">
                                <input type="hidden" name="returnTo" value={contractsBack} />
                                <input name="reason" placeholder="Комментарий (необязательно)" className="input" />
                                <SubmitButton className="btn btn-sm w-full" confirm="Закрыть договор?">
                                  Закрыть договор
                                </SubmitButton>
                              </form>
                            )}
                            {c.status !== "CANCELLED" && (
                              <form action={adminSetContractStatus.bind(null, c.id, "CANCELLED")} className="space-y-2 rounded-2xl border border-rose-200 p-3 dark:border-rose-500/30">
                                <input type="hidden" name="returnTo" value={contractsBack} />
                                <input name="reason" placeholder="Причина отмены (необязательно)" className="input" />
                                <SubmitButton className="btn-danger btn-sm w-full" confirm="Отменить договор? Оплаты и график сохранятся, договор получит статус «Отменён».">
                                  Отменить договор
                                </SubmitButton>
                              </form>
                            )}
                            {c.status !== "ACTIVE" && (
                              <form action={adminSetContractStatus.bind(null, c.id, "ACTIVE")}>
                                <input type="hidden" name="returnTo" value={contractsBack} />
                                <SubmitButton className="btn-sec btn-sm w-full" confirm="Вернуть договор в действующие?">
                                  Вернуть в действующие
                                </SubmitButton>
                              </form>
                            )}
                          </div>
                        </Modal>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          )}
        </Card>
      ) : (
        <Card title={"Заявки (последние " + applications.length + ")"}>
          {applications.length === 0 ? (
            <Empty>Заявки не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Дата</th>
                  <th>Компания</th>
                  <th>Заявитель</th>
                  <th>Товар и цена</th>
                  <th>Источник</th>
                  <th>Статус</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {applications.map((a) => (
                  <tr key={a.id}>
                    <td className="text-xs">{formatDate(a.createdAt)}</td>
                    <td>
                      <Link
                        href={"/admin/companies/" + a.org.id}
                        className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                      >
                        {a.org.name}
                      </Link>
                    </td>
                    <td className="text-xs">
                      <div className="font-semibold">{a.fullName}</div>
                      <div className="muted">{formatPhone(a.phone)}</div>
                    </td>
                    <td className="text-xs">
                      <div className="font-medium">{a.productName}</div>
                      <div className="muted">
                        <Money v={a.price} /> · {a.termMonths} мес.
                      </div>
                    </td>
                    <td className="text-xs">
                      <Badge tone="slate">{a.source}</Badge>
                    </td>
                    <td>
                      <Badge tone={APP_STATUS_TONE[a.status]}>{APP_STATUS_LABEL[a.status]}</Badge>
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Modal trigger="Статус" title={"Заявка: " + a.fullName} triggerClass="btn-sec btn-sm">
                          <form action={adminSetApplicationStatus.bind(null, a.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={appsBack} />
                            <label className="block text-xs">
                              <span className="muted">Статус заявки</span>
                              <select name="status" defaultValue={a.status} className="input mt-1">
                                {(Object.keys(APP_STATUS_LABEL) as ApplicationStatus[]).map((st) => (
                                  <option key={st} value={st}>
                                    {APP_STATUS_LABEL[st]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <SubmitButton className="btn w-full">Сохранить статус</SubmitButton>
                          </form>
                        </Modal>
                        <form action={adminDeleteApplication.bind(null, a.id, appsBack)}>
                          <SubmitButton className="btn-danger btn-sm" confirm={"Удалить заявку " + a.fullName + "? Это действие необратимо."}>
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
      )}
    </div>
  );
}
