import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { clientScope, canManageContracts } from "@/lib/access";
import { PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { formatPhone, normalizePhone, normalizePassport } from "@/lib/normalize";
import { todayDate } from "@/lib/dates";
import { overdueInfo } from "@/lib/money";
import { appUrl } from "@/lib/url";
import { ClientsList, type ClientRow } from "@/components/lists/ClientsList";
import { removeClientFromBlacklist } from "./actions";

export const metadata = { title: "Клиенты" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ q?: string; tab?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser();
  const today = todayDate();
  const [clients, bl, guarContracts] = await Promise.all([
    prisma.client.findMany({
      where: clientScope(u),
      orderBy: { createdAt: "desc" },
      take: 2000,
      include: {
        contracts: {
          select: {
            status: true,
            schedule: { select: { dueDate: true, amount: true, paidAmount: true } },
          },
        },
      },
    }),
    prisma.blacklistEntry.findMany({ where: { orgId: u.orgId }, select: { phone: true, passport: true } }),
    prisma.contract.findMany({ where: { orgId: u.orgId, status: { not: "CANCELLED" } }, select: { guarantors: true } }),
  ]);

  const blPhones = new Set(bl.map((b) => normalizePhone(b.phone)).filter((p) => p.length >= 10));
  const blPass = new Set(bl.map((b) => normalizePassport(b.passport)).filter((p) => p.length >= 6));
  const guarPhones = new Set<string>();
  for (const k of guarContracts) {
    if (!Array.isArray(k.guarantors)) continue;
    for (const g of k.guarantors) {
      if (g && typeof g === "object" && !Array.isArray(g) && typeof (g as { phone?: unknown }).phone === "string") {
        const p = normalizePhone((g as { phone: string }).phone);
        if (p.length >= 10) guarPhones.add(p);
      }
    }
  }

  const rows: ClientRow[] = clients.map((c) => {
    const activeContracts = c.contracts.filter((x) => x.status === "ACTIVE");
    let remaining = 0;
    let overdue = 0;
    for (const k of activeContracts) {
      const info = overdueInfo(k.schedule, today);
      remaining += info.remaining;
      overdue += info.overdueAmount;
    }
    const phone = normalizePhone(c.phone);
    const pass = normalizePassport(c.passport);
    return {
      id: c.id,
      name: c.fullName,
      phone,
      phoneFmt: formatPhone(c.phone),
      address: c.address ?? "",
      passport: c.passport ?? "",
      createdAt: c.createdAt.toISOString(),
      cabinet: appUrl("/c/" + c.publicToken),
      deals: c.contracts.filter((x) => x.status !== "CANCELLED").length,
      active: activeContracts.length,
      remaining,
      overdue,
      blacklisted: blPhones.has(phone) || (pass.length >= 6 && blPass.has(pass)),
      guarantor: guarPhones.has(phone),
    };
  });

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Клиенты"
        subtitle={rows.length + " в списке"}
        actions={canManageContracts(u) && <Link href="/clients/new" className="btn">+ Клиент</Link>}
      />
      <ClientsList
        rows={rows}
        initialQ={sp.q ?? ""}
        initialTab={sp.tab ?? "all"}
        canManage={canManageContracts(u)}
        canBlacklist={u.org.blacklistEnabled}
        removeFromBlacklist={removeClientFromBlacklist}
      />
    </div>
  );
}
