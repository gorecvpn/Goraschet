import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { ACTION_LABEL } from "@/lib/audit";
import {
  AUDIT_ACTOR_OPTIONS,
  AUDIT_CATEGORY_OPTIONS,
  buildAuditWhere,
  extractAuditActor,
  formatAuditDetails,
  parseAuditActorFilter,
  parseAuditCategoryFilter,
} from "@/lib/auditFormat";
import { formatDateTime } from "@/lib/dates";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";

export const metadata = { title: "Журнал аудита" };

const PAGE_SIZE = 50;

function buildQueryString(params: Record<string, string | number | undefined>) {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && String(v).trim() !== "" && String(v) !== "all") {
      sp.set(k, String(v));
    }
  }
  const s = sp.toString();
  return s ? "?" + s : "";
}

export default async function AdminAuditPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    orgId?: string;
    actor?: string;
    category?: string;
    from?: string;
    to?: string;
    page?: string;
  }>;
}) {
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "audit.read")) {
    return <AdminForbidden role={admin.role} section="Журнал аудита" />;
  }
  const sp = await searchParams;

  const q = (sp.q ?? "").trim();
  const orgId = (sp.orgId ?? "").trim();
  const actor = parseAuditActorFilter(sp.actor);
  const category = parseAuditCategoryFilter(sp.category);
  const from = (sp.from ?? "").trim();
  const to = (sp.to ?? "").trim();
  const rawPage = parseInt(sp.page ?? "1", 10);
  const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;

  const where = buildAuditWhere({ q, orgId, actor, category, from, to });

  const [totalCount, adminActionsCount, orgs, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.count({ where: { AND: [where, { action: { startsWith: "admin." } }] } }),
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.auditLog.findMany({
      where,
      include: {
        org: { select: { id: true, name: true } },
        user: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const rangeStart = totalCount === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const rangeEnd = Math.min(safePage * PAGE_SIZE, totalCount);

  const filterParams = {
    q: q || undefined,
    orgId: orgId || undefined,
    actor: actor !== "all" ? actor : undefined,
    category: category !== "all" ? category : undefined,
    from: from || undefined,
    to: to || undefined,
  };
  const hasFilters = Object.values(filterParams).some(Boolean);
  const exportHref = "/api/admin/export/audit" + buildQueryString(filterParams);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Журнал аудита"
        subtitle="Полная история действий администраторов платформы ГораСчёт и сотрудников компаний"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={exportHref} className="btn-sec btn-sm">
              ⇅ Экспорт CSV
            </a>
            <Link href="/admin/system" className="btn-sec btn-sm">
              Система и бэкапы →
            </Link>
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Stat
          label="Найдено записей"
          value={totalCount.toLocaleString("ru-RU")}
          hint={hasFilters ? "С учётом активных фильтров" : "За всё время работы платформы"}
          accent="mint"
        />
        <Stat
          label="Действия админов платформы"
          value={adminActionsCount.toLocaleString("ru-RU")}
          hint="В текущей выборке"
          accent="lavender"
        />
        <Stat
          label="Страница"
          value={`${safePage} из ${totalPages}`}
          hint={totalCount > 0 ? `Показаны ${rangeStart}–${rangeEnd}` : "Нет записей"}
          accent="sky"
        />
      </div>

      <Card title="Фильтры журнала">
        <form method="get" className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <label className="label" htmlFor="audit-q">Поиск</label>
            <input
              id="audit-q"
              name="q"
              defaultValue={q}
              placeholder="Действие, e-mail, компания, объект..."
              className="input"
            />
          </div>
          <div>
            <label className="label" htmlFor="audit-org">Компания</label>
            <select id="audit-org" name="orgId" defaultValue={orgId} className="input">
              <option value="">Все компании</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="audit-actor">Кто выполнил</label>
            <select id="audit-actor" name="actor" defaultValue={actor} className="input">
              {AUDIT_ACTOR_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="audit-category">Категория</label>
            <select id="audit-category" name="category" defaultValue={category} className="input">
              {AUDIT_CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="label" htmlFor="audit-from">С (МСК)</label>
              <input id="audit-from" type="date" name="from" defaultValue={from} className="input" />
            </div>
            <div>
              <label className="label" htmlFor="audit-to">По (МСК)</label>
              <input id="audit-to" type="date" name="to" defaultValue={to} className="input" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-6">
            <button type="submit" className="btn btn-sm">
              Применить фильтры
            </button>
            {hasFilters && (
              <Link href="/admin/audit" className="btn-sec btn-sm">
                Сбросить
              </Link>
            )}
            <span className="muted ml-auto text-xs">
              Экспорт CSV учитывает выбранные фильтры (до 5 000 записей)
            </span>
          </div>
        </form>
      </Card>

      <Card
        title={`События (${totalCount.toLocaleString("ru-RU")})`}
        actions={
          totalPages > 1 ? (
            <div className="flex items-center gap-2">
              {safePage > 1 ? (
                <Link
                  href={"/admin/audit" + buildQueryString({ ...filterParams, page: safePage - 1 })}
                  className="btn-sec btn-sm"
                >
                  ← Назад
                </Link>
              ) : (
                <span className="btn-sec btn-sm pointer-events-none opacity-40">← Назад</span>
              )}
              <span className="muted text-xs tabular-nums">
                {safePage} / {totalPages}
              </span>
              {safePage < totalPages ? (
                <Link
                  href={"/admin/audit" + buildQueryString({ ...filterParams, page: safePage + 1 })}
                  className="btn-sec btn-sm"
                >
                  Вперёд →
                </Link>
              ) : (
                <span className="btn-sec btn-sm pointer-events-none opacity-40">Вперёд →</span>
              )}
            </div>
          ) : undefined
        }
      >
        {logs.length === 0 ? (
          <Empty>По выбранным фильтрам записей аудита не найдено</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Время (МСК)</th>
                <th>Кто выполнил</th>
                <th>Компания</th>
                <th>Действие</th>
                <th>Детали</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((a) => {
                const actorInfo = extractAuditActor(a);
                const detailsText = formatAuditDetails(a.details);
                return (
                  <tr key={a.id}>
                    <td className="muted whitespace-nowrap text-xs tabular-nums">
                      {formatDateTime(a.createdAt)}
                    </td>
                    <td className="text-xs">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {actorInfo.kind === "admin" ? (
                          <Badge tone="green">Платформа</Badge>
                        ) : actorInfo.kind === "company" ? (
                          <Badge tone="blue">Компания</Badge>
                        ) : (
                          <Badge tone="slate">Система</Badge>
                        )}
                        <span className="font-medium text-[#0f241b] dark:text-white">
                          {actorInfo.email ?? actorInfo.label}
                        </span>
                      </div>
                      {actorInfo.kind === "company" && actorInfo.label && (
                        <div className="muted mt-0.5 text-[11px]">{actorInfo.label}</div>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      <Link
                        href={"/admin/companies/" + a.org.id}
                        className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                      >
                        {a.org.name}
                      </Link>
                    </td>
                    <td className="text-xs">
                      <div className="font-semibold text-[#0f241b] dark:text-white">
                        {ACTION_LABEL[a.action] ?? a.action}
                      </div>
                      <div className="muted font-mono text-[10px]">
                        {a.action} · {a.entity}
                      </div>
                    </td>
                    <td className="max-w-md text-xs text-[#284237] dark:text-emerald-100/80">
                      {detailsText ? (
                        <span className="break-words">{detailsText}</span>
                      ) : (
                        <span className="muted">—</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}

        {totalPages > 1 && (
          <div className="mt-4 flex items-center justify-between border-t border-[#0f2d1e]/[0.06] pt-3 dark:border-emerald-400/10">
            <span className="muted text-xs tabular-nums">
              Показано {rangeStart}–{rangeEnd} из {totalCount.toLocaleString("ru-RU")}
            </span>
            <div className="flex items-center gap-2">
              {safePage > 1 ? (
                <Link
                  href={"/admin/audit" + buildQueryString({ ...filterParams, page: safePage - 1 })}
                  className="btn-sec btn-sm"
                >
                  ← Предыдущая
                </Link>
              ) : (
                <span className="btn-sec btn-sm pointer-events-none opacity-40">← Предыдущая</span>
              )}
              {safePage < totalPages ? (
                <Link
                  href={"/admin/audit" + buildQueryString({ ...filterParams, page: safePage + 1 })}
                  className="btn-sec btn-sm"
                >
                  Следующая →
                </Link>
              ) : (
                <span className="btn-sec btn-sm pointer-events-none opacity-40">Следующая →</span>
              )}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
