import Link from "next/link";
import type { ApplicationStatus, Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import {
  adminDeleteApplication,
  adminSetApplicationStatus,
  adminUpdateApplication,
} from "../../actions";
import { formatDate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { formatPhone } from "@/lib/normalize";
import { APP_STATUS_LABEL } from "@/lib/applications";

export const metadata = { title: "Заявки всех компаний" };

const APP_STATUS_TONE: Record<ApplicationStatus, "slate" | "green" | "red" | "amber" | "blue"> = {
  NEW: "blue",
  IN_REVIEW: "amber",
  NEEDS_INFO: "amber",
  APPROVED: "green",
  CONTRACTED: "green",
  REJECTED: "red",
  CANCELLED: "slate",
};

const FILTER_STATUSES: ApplicationStatus[] = [
  "NEW",
  "IN_REVIEW",
  "NEEDS_INFO",
  "APPROVED",
  "CONTRACTED",
  "REJECTED",
  "CANCELLED",
];

export default async function AdminApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string; status?: string; q?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "contracts.read")) {
    return <AdminForbidden role={admin.role} section="Заявки" />;
  }

  const canWrite = hasAdminPermission(admin.role, "companies.write");
  const canDelete = hasAdminPermission(admin.role, "companies.delete");

  const orgId = (sp.orgId ?? "").trim();
  const q = (sp.q ?? "").trim();
  const status = FILTER_STATUSES.includes((sp.status ?? "") as ApplicationStatus)
    ? ((sp.status ?? "") as ApplicationStatus)
    : "ALL";

  const returnParams = new URLSearchParams();
  if (orgId) returnParams.set("orgId", orgId);
  if (status !== "ALL") returnParams.set("status", status);
  if (q) returnParams.set("q", q);
  const returnTo = "/admin/applications" + (returnParams.toString() ? "?" + returnParams.toString() : "");

  const baseWhere: Prisma.ApplicationWhereInput = orgId ? { orgId } : {};
  const where: Prisma.ApplicationWhereInput = {
    ...baseWhere,
    ...(status !== "ALL" ? { status } : {}),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { phone: { contains: q.replace(/\D/g, "") || q, mode: "insensitive" } },
            { productName: { contains: q, mode: "insensitive" } },
            { org: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [orgs, groups, apps] = await Promise.all([
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.application.groupBy({ by: ["status"], where: baseWhere, _count: { id: true } }),
    prisma.application.findMany({
      where,
      include: {
        org: { select: { id: true, name: true, contractPrefix: true } },
        contract: { select: { id: true, number: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 250,
    }),
  ]);

  const countBy = (s: ApplicationStatus) => groups.find((g) => g.status === s)?._count.id ?? 0;
  const totalApps = groups.reduce((acc, g) => acc + g._count.id, 0);
  const newCount = countBy("NEW");
  const approvedCount = countBy("APPROVED");
  const contractedCount = countBy("CONTRACTED");
  const selectedOrgName = orgId ? orgs.find((o) => o.id === orgId)?.name : null;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Заявки на рассрочку"
        subtitle={
          selectedOrgName
            ? "Заявки компании «" + selectedOrgName + "» · показано " + apps.length
            : "Все заявки со всех витрин и компаний · всего " + totalApps
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего заявок" value={totalApps} hint={"В выборке: " + apps.length} accent="mint" />
        <Stat label="Новые" value={newCount} hint="Ждут решения" tone={newCount > 0 ? "warn" : "good"} />
        <Stat label="Одобрено" value={approvedCount} hint="Готовы к оформлению" accent="sky" />
        <Stat label="Оформлены в договор" value={contractedCount} hint="Успешная конверсия" accent="lavender" />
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
          <select name="status" defaultValue={status} className="inp w-full sm:w-48">
            <option value="ALL">Все статусы</option>
            {FILTER_STATUSES.map((s) => (
              <option key={s} value={s}>
                {APP_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <input
            name="q"
            defaultValue={q}
            placeholder="Поиск: ФИО, телефон, товар..."
            className="inp min-w-[200px] flex-1"
          />
          <button type="submit" className="btn btn-sm">
            Применить
          </button>
          {(orgId || status !== "ALL" || q) && (
            <Link href="/admin/applications" className="btn-sec btn-sm">
              Сбросить
            </Link>
          )}
        </form>
      </Card>

      <Card title={"Список заявок (" + apps.length + ")"}>
        {apps.length === 0 ? (
          <Empty>Заявок по заданным фильтрам нет.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Дата</th>
                <th>Компания</th>
                <th>Клиент</th>
                <th>Товар и условия</th>
                <th className="text-right">Цена</th>
                <th>Статус</th>
                <th className="text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {apps.map((a) => (
                <tr key={a.id}>
                  <td className="whitespace-nowrap tabular-nums">{formatDate(a.createdAt)}</td>
                  <td>
                    <Link
                      href={"/admin/companies/" + a.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {a.org.name}
                    </Link>
                  </td>
                  <td>
                    <div className="font-semibold text-[#0d2118] dark:text-white">{a.fullName}</div>
                    <div className="muted text-xs tabular-nums">{formatPhone(a.phone)}</div>
                  </td>
                  <td>
                    <div className="font-medium">{a.productName}</div>
                    <div className="muted text-xs tabular-nums">
                      Срок: {a.termMonths} мес.
                      {a.downPayment > 0 ? " · Взнос: " + formatRub(a.downPayment) : ""}
                      {a.contract ? " · Договор №" + a.org.contractPrefix + a.contract.number : ""}
                    </div>
                    {a.note && <div className="muted mt-0.5 text-xs">Комментарий: {a.note}</div>}
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={a.price} className="font-semibold" />
                  </td>
                  <td>
                    <Badge tone={APP_STATUS_TONE[a.status]}>{APP_STATUS_LABEL[a.status]}</Badge>
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canWrite && (
                        <Modal trigger="Статус" title={"Статус заявки: " + a.fullName} triggerClass="btn-sec btn-sm">
                          <form action={adminSetApplicationStatus.bind(null, a.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <div>
                              <label className="lbl">Новый статус</label>
                              <select name="status" className="inp" defaultValue={a.status}>
                                <option value="NEW">{APP_STATUS_LABEL.NEW}</option>
                                <option value="IN_REVIEW">{APP_STATUS_LABEL.IN_REVIEW}</option>
                                <option value="NEEDS_INFO">{APP_STATUS_LABEL.NEEDS_INFO}</option>
                                <option value="APPROVED">{APP_STATUS_LABEL.APPROVED}</option>
                                <option value="REJECTED">{APP_STATUS_LABEL.REJECTED}</option>
                                <option value="CANCELLED">{APP_STATUS_LABEL.CANCELLED}</option>
                                {a.contractId && <option value="CONTRACTED">{APP_STATUS_LABEL.CONTRACTED}</option>}
                              </select>
                            </div>
                            <div>
                              <label className="lbl">Комментарий / причина решения</label>
                              <textarea
                                name="note"
                                rows={2}
                                className="inp"
                                defaultValue={a.note ?? ""}
                                placeholder="Укажите причину отказа или заметку"
                              />
                            </div>
                            <SubmitButton className="btn w-full">Сохранить статус</SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canWrite && (
                        <Modal trigger="Изм." title={"Редактировать заявку: " + a.fullName} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdateApplication.bind(null, a.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label className="lbl">ФИО</label>
                                <input name="fullName" className="inp" required defaultValue={a.fullName} />
                              </div>
                              <div>
                                <label className="lbl">Телефон</label>
                                <input name="phone" className="inp" required defaultValue={a.phone} />
                              </div>
                            </div>
                            <div>
                              <label className="lbl">Товар</label>
                              <input name="productName" className="inp" required defaultValue={a.productName} />
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <div>
                                <label className="lbl">Цена, ₽</label>
                                <input
                                  name="price"
                                  type="number"
                                  step="0.01"
                                  className="inp"
                                  required
                                  defaultValue={(a.price / 100).toString()}
                                />
                              </div>
                              <div>
                                <label className="lbl">Первый взнос, ₽</label>
                                <input
                                  name="downPayment"
                                  type="number"
                                  step="0.01"
                                  className="inp"
                                  defaultValue={(a.downPayment / 100).toString()}
                                />
                              </div>
                              <div>
                                <label className="lbl">Срок, мес.</label>
                                <input
                                  name="termMonths"
                                  type="number"
                                  min={1}
                                  max={120}
                                  className="inp"
                                  required
                                  defaultValue={a.termMonths}
                                />
                              </div>
                            </div>
                            <div>
                              <label className="lbl">Комментарий</label>
                              <textarea name="note" rows={2} className="inp" defaultValue={a.note ?? ""} />
                            </div>
                            <SubmitButton className="btn w-full">Сохранить заявку</SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canDelete && (
                        <Modal trigger="Удалить" title="Удалить заявку" triggerClass="btn-danger btn-sm">
                          <form action={adminDeleteApplication.bind(null, a.id, returnTo)} className="space-y-3">
                            <p className="text-sm">
                              Удалить заявку от <b>{a.fullName}</b> на товар «{a.productName}» ({a.org.name})? Это
                              действие нельзя отменить.
                            </p>
                            <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                          </form>
                        </Modal>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
