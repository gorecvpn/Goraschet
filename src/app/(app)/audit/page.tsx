import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { AuditList, type AuditRow } from "@/components/lists/AuditList";
import { ACTION_LABEL, auditEntityCategory, formatAuditDetails } from "@/lib/audit";
import { formatDateTime } from "@/lib/dates";
import Link from "next/link";

export const metadata = { title: "Журнал действий" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ user?: string; entity?: string; page?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const [users, logs] = await Promise.all([
    prisma.user.findMany({ where: { orgId: u.orgId }, select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.auditLog.findMany({
      where: { orgId: u.orgId, ...(sp.user ? { userId: sp.user } : {}) },
      include: { user: true },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * 100,
      take: 101,
    }),
  ]);
  const link = (e: string, id: string | null) =>
    id && (e === "contract" || e === "client" || e === "investor") ? "/" + e + "s/" + id : null;

  const rows: AuditRow[] = logs.slice(0, 100).map((l) => ({
    id: l.id,
    createdAtLabel: formatDateTime(l.createdAt),
    actorId: l.userId ?? "",
    actorName: l.user?.name ?? "система",
    actionLabel: ACTION_LABEL[l.action] ?? l.action,
    category: auditEntityCategory(l.entity, l.action),
    href: link(l.entity, l.entityId),
    detailsText: l.details ? formatAuditDetails(l.details) : "",
  }));

  return (
    <div>
      <PageHeader title="Журнал действий" subtitle="Кто, когда и что изменил" />
      <AuditList rows={rows} users={users} initialUser={sp.user ?? ""} initialCategory={sp.entity ?? "all"} />
      {(page > 1 || logs.length > 100) && (
        <div className="mt-3 flex gap-2">
          {page > 1 && <Link className="btn-sec btn-sm" href={"/audit?page=" + (page - 1) + (sp.user ? "&user=" + sp.user : "")}>← Новее</Link>}
          {logs.length > 100 && <Link className="btn-sec btn-sm" href={"/audit?page=" + (page + 1) + (sp.user ? "&user=" + sp.user : "")}>Старее →</Link>}
        </div>
      )}
    </div>
  );
}
