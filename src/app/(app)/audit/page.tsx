import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Table, Empty } from "@/components/ui";
import { ACTION_LABEL } from "@/lib/audit";
import { formatDateTime } from "@/lib/dates";
import Link from "next/link";

export const metadata = { title: "Журнал действий" };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ user?: string; page?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const page = Math.max(1, parseInt(sp.page ?? "1", 10) || 1);
  const users = await prisma.user.findMany({ where: { orgId: u.orgId } });
  const logs = await prisma.auditLog.findMany({ where: { orgId: u.orgId, ...(sp.user ? { userId: sp.user } : {}) }, include: { user: true }, orderBy: { createdAt: "desc" }, skip: (page - 1) * 100, take: 101 });
  const link = (e: string, id: string | null) => (id && (e === "contract" || e === "client" || e === "investor") ? "/" + e + "s/" + id : id && e === "application" ? "/applications/" + id : null);
  return (
    <div>
      <PageHeader title="Журнал действий" subtitle="Кто и когда что сделал" actions={
        <form className="flex gap-2"><select name="user" defaultValue={sp.user ?? ""} className="input"><option value="">Все сотрудники</option>{users.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><button className="btn-sec">Фильтр</button></form>
      } />
      <Card>
        {logs.length === 0 ? <Empty>Записей нет</Empty> : (
          <Table>
            <thead><tr><th>Когда</th><th>Кто</th><th>Действие</th><th>Подробности</th></tr></thead>
            <tbody>{logs.slice(0, 100).map((l) => {
              const href = link(l.entity, l.entityId);
              return (
                <tr key={l.id}>
                  <td className="whitespace-nowrap text-xs">{formatDateTime(l.createdAt)}</td>
                  <td>{l.user?.name ?? "система"}</td>
                  <td>{href ? <Link className="link" href={href}>{ACTION_LABEL[l.action] ?? l.action}</Link> : ACTION_LABEL[l.action] ?? l.action}</td>
                  <td className="muted max-w-md truncate font-mono text-xs">{l.details ? JSON.stringify(l.details) : ""}</td>
                </tr>
              );
            })}</tbody>
          </Table>
        )}
        <div className="mt-3 flex gap-2">
          {page > 1 && <Link className="btn-sec btn-sm" href={"/audit?page=" + (page - 1) + (sp.user ? "&user=" + sp.user : "")}>← Новее</Link>}
          {logs.length > 100 && <Link className="btn-sec btn-sm" href={"/audit?page=" + (page + 1) + (sp.user ? "&user=" + sp.user : "")}>Старее →</Link>}
        </div>
      </Card>
    </div>
  );
}
