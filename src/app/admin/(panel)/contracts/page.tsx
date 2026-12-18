import Link from "next/link";
import { redirect } from "next/navigation";
import type { ContractStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { adminDeleteContract, adminSetContractStatus } from "../../actions";
import { formatDate, todayDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";

export const metadata = { title: "Договоры всех компаний" };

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
  searchParams: Promise<{ view?: string; orgId?: string; q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  if (sp.view === "applications") {
    const p = new URLSearchParams();
    if (sp.orgId) p.set("orgId", sp.orgId);
    if (sp.q) p.set("q", sp.q);
    redirect("/admin/applications" + (p.toString() ? "?" + p.toString() : ""));
  }

  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "contracts.read")) {
    return <AdminForbidden role={admin.role} section="Договоры" />;
  }

  const orgId = (sp.orgId ?? "").trim();
  const q = (sp.q ?? "").trim();
  const f = sp.f === "ACTIVE" || sp.f === "CLOSED" || sp.f === "CANCELLED" ? sp.f : "all";
  const today = todayDate();
  const orgWhere = orgId ? { orgId } : {};

  const [orgs, contractGroups, totalPaymentsAgg, activeScheduleItems] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.contract.groupBy({
      by: ["status"],
      where: orgWhere,
      _count: { id: true },
      _sum: { total: true, downPayment: true, payoffDiscount: true },
    }),
    prisma.payment.aggregate({
      where: { ...orgWhere, contract: { status: { not: "CANCELLED" } } },
      _sum: { amount: true },
    }),
    prisma.scheduleItem.findMany({
      where: { contract: { status: "ACTIVE", ...orgWhere } },
      select: { amount: true, paidAmount: true, dueDate: true },
    }),
  ]);

  const totalContracts = contractGroups.reduce((a, b) => a + b._count.id, 0);
  const activeCount = contractGroups.find((g) => g.status === "ACTIVE")?._count.id ?? 0;
  const closedCount = contractGroups.find((g) => g.status === "CLOSED")?._count.id ?? 0;
  const cancelledCount = contractGroups.find((g) => g.status === "CANCELLED")?._count.id ?? 0;
  const nonCancelledSum = contractGroups
    .filter((g) => g.status !== "CANCELLED")
    .reduce((a, b) => a + (b._sum.total ?? 0), 0);
  // Payment уже включает записи с kind = DOWN_PAYMENT, поэтому повторно downPayment не прибавляем.
  const paidTotal = totalPaymentsAgg._sum.amount ?? 0;
  let remainingTotal = 0;
  let overdueAmount = 0;
  for (const it of activeScheduleItems) {
    const left = Math.max(0, it.amount - it.paidAmount);
    remainingTotal += left;
    if (it.dueDate.getTime() < today.getTime()) overdueAmount += left;
  }

  const numQuery = Number.parseInt(q.replace(/\D/g, ""), 10);
  const backParams = new URLSearchParams();
  if (orgId) backParams.set("orgId", orgId);
  if (f !== "all") backParams.set("f", f);
  if (q) backParams.set("q", q);
  const contractsBack = "/admin/contracts" + (backParams.toString() ? "?" + backParams.toString() : "");

  const contracts = await prisma.contract.findMany({
    where: {
      ...orgWhere,
      ...(f !== "all" ? { status: f } : {}),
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
      payments: { select: { amount: true, kind: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const selectedOrgName = orgId ? orgs.find((o) => o.id === orgId)?.name : null;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Договоры"
        subtitle={
          selectedOrgName
            ? "Договоры рассрочки компании «" + selectedOrgName + "» · показано " + contracts.length
            : "Сквозной реестр договоров рассрочки всех компаний платформы · всего " + totalContracts
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href={orgId ? "/admin/applications?orgId=" + orgId : "/admin/applications"} className="btn-sec btn-sm">
              Заявки →
            </Link>
            <a href="/api/admin/export/contracts" className="btn-sec btn-sm">
              Скачать CSV
            </a>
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
        <Stat label="Сумма портфеля" value={formatRub(nonCancelledSum)} hint="Без отменённых" accent="sky" />
        <Stat
          label="Оплачено всего"
          value={formatRub(paidTotal)}
          hint={"Остаток: " + formatRub(remainingTotal)}
          tone="good"
          accent="lavender"
        />
        <Stat
          label="Просрочено по графику"
          value={formatRub(overdueAmount)}
          hint="Без пеней и штрафов (халяль)"
          tone={overdueAmount > 0 ? "bad" : "good"}
          accent="peach"
        />
      </div>

      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select name="orgId" defaultValue={orgId} className="inp w-full sm:w-56">
            <option value="">Все компании</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <select name="f" defaultValue={f} className="inp w-full sm:w-44">
            <option value="all">Все статусы</option>
            <option value="ACTIVE">Активные</option>
            <option value="CLOSED">Закрытые</option>
            <option value="CANCELLED">Отменённые</option>
          </select>
          <input
            name="q"
            defaultValue={q}
            placeholder="Поиск: № договора, клиент, телефон, товар..."
            className="inp min-w-[200px] flex-1"
          />
          <button type="submit" className="btn btn-sm">
            Применить
          </button>
          {(orgId || f !== "all" || q) && (
            <Link href="/admin/contracts" className="btn-sec btn-sm">
              Сбросить
            </Link>
          )}
        </form>
      </Card>

      <Card title={"Реестр договоров (" + contracts.length + ")"}>
        {contracts.length === 0 ? (
          <Empty>Договоры по заданным параметрам не найдены.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>№ и дата</th>
                <th>Компания</th>
                <th>Клиент</th>
                <th>Товар</th>
                <th className="text-right">Сумма</th>
                <th className="text-right">Оплачено / Остаток</th>
                <th>Статус</th>
                <th className="text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {contracts.map((c) => {
                const hasDownRow = c.payments.some((p) => p.kind === "DOWN_PAYMENT");
                const paid = c.payments.reduce((a, b) => a + b.amount, 0) + (hasDownRow ? 0 : c.downPayment);
                const left = c.status === "ACTIVE" ? Math.max(0, c.total - c.payoffDiscount - paid) : 0;
                return (
                  <tr key={c.id}>
                    <td className="whitespace-nowrap">
                      <div className="font-mono text-xs font-bold tabular-nums">{c.org.contractPrefix + c.number}</div>
                      <div className="muted text-[11px] tabular-nums">{formatDate(c.startDate)}</div>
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
                      <div className="muted tabular-nums">{formatPhone(c.client.phone)}</div>
                    </td>
                    <td className="text-xs">
                      <div className="font-medium">{c.productName}</div>
                      <div className="muted tabular-nums">{c.termMonths} мес.</div>
                    </td>
                    <td className="whitespace-nowrap text-right tabular-nums">
                      <Money v={c.total} className="font-semibold" />
                    </td>
                    <td className="whitespace-nowrap text-right text-xs tabular-nums">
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
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <a
                          href={"/api/contracts/" + c.id + "/pdf"}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn-sec btn-sm"
                          title="Скачать PDF договора Мурабаха"
                        >
                          PDF
                        </a>
                        {c.status === "ACTIVE" ? (
                          <>
                            <form action={adminSetContractStatus.bind(null, c.id, "CLOSED")}>
                              <SubmitButton
                                className="btn-sec btn-sm"
                                confirm={"Отметить договор " + c.org.contractPrefix + c.number + " закрытым?"}
                              >
                                Закрыть
                              </SubmitButton>
                            </form>
                            <form action={adminSetContractStatus.bind(null, c.id, "CANCELLED")}>
                              <SubmitButton
                                className="btn-sec btn-sm text-rose-600"
                                confirm={"Отменить договор " + c.org.contractPrefix + c.number + "?"}
                              >
                                Отменить
                              </SubmitButton>
                            </form>
                          </>
                        ) : (
                          <form action={adminSetContractStatus.bind(null, c.id, "ACTIVE")}>
                            <SubmitButton className="btn-sec btn-sm">Вернуть</SubmitButton>
                          </form>
                        )}
                        {hasAdminPermission(admin.role, "companies.delete") && (
                          <form action={adminDeleteContract.bind(null, c.id, contractsBack)}>
                            <SubmitButton
                              className="btn-danger btn-sm"
                              confirm={
                                "Удалить договор " +
                                c.org.contractPrefix +
                                c.number +
                                " вместе с графиком и оплатами навсегда?"
                              }
                            >
                              Удалить
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
