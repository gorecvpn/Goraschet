import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { sortMasterOrgs, type MasterOrgSummary } from "@/lib/masterOrg";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!u.isMasterOwner) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);

  const [orgs, activeContractGroups, dueContracts] = await Promise.all([
    prisma.organization.findMany({
      select: {
        id: true,
        name: true,
        contractCity: true,
        isMasterOrg: true,
        createdAt: true,
        users: {
          where: { role: "OWNER", active: true },
          orderBy: { createdAt: "asc" },
          take: 1,
          select: { name: true, email: true, phone: true },
        },
        _count: { select: { clients: true } },
      },
    }),
    prisma.contract.groupBy({
      by: ["orgId"],
      where: { status: "ACTIVE" },
      _count: { _all: true },
    }),
    prisma.contract.findMany({
      where: {
        status: "ACTIVE",
        schedule: { some: { dueDate: { lt: todayStart } } },
      },
      select: {
        orgId: true,
        schedule: {
          where: { dueDate: { lt: todayStart } },
          select: { amount: true, paidAmount: true },
        },
      },
    }),
  ]);

  const activeByOrg = new Map<string, number>();
  for (const row of activeContractGroups) {
    activeByOrg.set(row.orgId, row._count._all);
  }

  const overdueByOrg = new Map<string, number>();
  for (const c of dueContracts) {
    const hasOverdue = c.schedule.some((item) => item.paidAmount < item.amount);
    if (hasOverdue) {
      overdueByOrg.set(c.orgId, (overdueByOrg.get(c.orgId) ?? 0) + 1);
    }
  }

  const list: MasterOrgSummary[] = orgs.map((o) => {
    const owner = o.users[0] ?? null;
    return {
      id: o.id,
      name: o.name,
      city: o.contractCity ?? null,
      isMasterOrg: o.isMasterOrg,
      isHome: o.id === u.homeOrgId,
      isCurrent: o.id === u.orgId,
      createdAt: o.createdAt.toISOString(),
      ownerName: owner?.name ?? null,
      ownerEmail: owner?.email ?? null,
      ownerPhone: owner?.phone ?? null,
      clientsCount: o._count.clients,
      activeContractsCount: activeByOrg.get(o.id) ?? 0,
      overdueContractsCount: overdueByOrg.get(o.id) ?? 0,
    };
  });

  return NextResponse.json({
    orgs: sortMasterOrgs(list, u.homeOrgId),
    homeOrgId: u.homeOrgId,
    activeOrgId: u.orgId,
  });
}
