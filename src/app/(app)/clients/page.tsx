import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canManageContracts } from "@/lib/access";
import { PageHeader, Card, Empty, Table, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { formatPhone, normalizePhone, normalizePassport } from "@/lib/normalize";

export const metadata = { title: "Клиенты" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const q = (sp.q ?? "").trim();
  const digits = normalizePhone(q);
  const pass = normalizePassport(q);
  const where = {
    ...clientScope(u),
    ...(q ? { OR: [{ fullName: { contains: q, mode: "insensitive" as const } }, ...(digits.length >= 3 ? [{ phone: { contains: digits.length >= 10 ? digits : q.replace(/\D/g, "") } }] : []), ...(pass.length >= 4 ? [{ passport: { contains: pass } }] : [])] } : {}),
  };
  const clients = await prisma.client.findMany({
    where, orderBy: { createdAt: "desc" }, take: 200,
    include: { manager: { select: { name: true } }, contracts: { select: { status: true } } },
  });
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Клиенты" subtitle={clients.length + (clients.length === 200 ? "+" : "") + " в списке"} actions={canManageContracts(u) && <Link href="/clients/new" className="btn">+ Клиент</Link>} />
      <Card>
        <form className="mb-3 flex gap-2">
          <input name="q" defaultValue={q} placeholder="Поиск: ФИО, телефон или паспорт" className="input" />
          <button className="btn-sec">Найти</button>
        </form>
        {clients.length === 0 ? <Empty>Клиентов не найдено</Empty> : (
          <Table>
            <thead><tr><th>ФИО</th><th>Телефон</th><th className="hidden sm:table-cell">Менеджер</th><th>Договоры</th></tr></thead>
            <tbody>
              {clients.map((c) => {
                const act = c.contracts.filter((x) => x.status === "ACTIVE").length;
                return (
                  <tr key={c.id}>
                    <td><Link href={"/clients/" + c.id} className="font-medium link">{c.fullName}</Link></td>
                    <td className="whitespace-nowrap">{formatPhone(c.phone)}</td>
                    <td className="muted hidden sm:table-cell">{c.manager?.name ?? "—"}</td>
                    <td>{act ? <Badge tone="green">{act} актив.</Badge> : <Badge>{c.contracts.length}</Badge>}</td>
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
