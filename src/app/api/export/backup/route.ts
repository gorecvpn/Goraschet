import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (u.role !== "OWNER") {
    return NextResponse.json({ error: "Доступно только владельцу компании" }, { status: 403 });
  }

  const orgId = u.orgId;
  const [
    org,
    users,
    tariffs,
    clients,
    contracts,
    payments,
    cashboxes,
    cashTransactions,
    investors,
    suppliers,
    products,
    applications,
    contactLogs,
    reminders,
    expenseCategories,
    salaryAccruals,
    blacklistEntries,
  ] = await Promise.all([
    prisma.organization.findUnique({
      where: { id: orgId },
      select: {
        id: true,
        name: true,
        phone: true,
        email: true,
        code: true,
        contractPrefix: true,
        nextContractNumber: true,
        roundTo: true,
        plan: true,
        subscriptionStatus: true,
        remindersEnabled: true,
        reminderDaysBefore: true,
        reminderOnDueDay: true,
        overdueReminderEveryDays: true,
        reminderHourFrom: true,
        reminderHourTo: true,
        requisites: true,
        scoringMinIncomeRatio: true,
        investorMode: true,
        investorDefaultShareBp: true,
        createdAt: true,
      },
    }),
    prisma.user.findMany({
      where: { orgId },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        role: true,
        seeAllClients: true,
        canDelete: true,
        monthlySalary: true,
        active: true,
        createdAt: true,
      },
    }),
    prisma.tariff.findMany({ where: { orgId } }),
    prisma.client.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.contract.findMany({
      where: { orgId },
      include: {
        schedule: { orderBy: { index: "asc" } },
        fundings: true,
      },
      orderBy: { number: "asc" },
    }),
    prisma.payment.findMany({ where: { orgId }, orderBy: { date: "asc" } }),
    prisma.cashbox.findMany({ where: { orgId } }),
    prisma.cashTransaction.findMany({ where: { orgId }, orderBy: { date: "asc" } }),
    prisma.investor.findMany({ where: { orgId } }),
    prisma.supplier.findMany({ where: { orgId } }),
    prisma.product.findMany({ where: { orgId } }),
    prisma.application.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.contactLog.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.reminder.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.expenseCategory.findMany({ where: { orgId } }),
    prisma.salaryAccrual.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
    prisma.blacklistEntry.findMany({ where: { orgId }, orderBy: { createdAt: "asc" } }),
  ]);

  await audit(u, "backup.json_download", "organization", orgId, {
    clients: clients.length,
    contracts: contracts.length,
    payments: payments.length,
  });

  const dateStamp = new Date().toISOString().slice(0, 10);
  const snapshot = {
    app: "ГораСчёт",
    version: 1,
    exportedAt: new Date().toISOString(),
    exportedBy: { id: u.id, name: u.name, email: u.email },
    counts: {
      users: users.length,
      clients: clients.length,
      contracts: contracts.length,
      payments: payments.length,
      cashboxes: cashboxes.length,
      investors: investors.length,
      products: products.length,
      applications: applications.length,
    },
    organization: org,
    users,
    tariffs,
    clients,
    contracts,
    payments,
    cashboxes,
    cashTransactions,
    investors,
    suppliers,
    products,
    applications,
    contactLogs,
    reminders,
    expenseCategories,
    salaryAccruals,
    blacklistEntries,
  };

  return new NextResponse(JSON.stringify(snapshot, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="goraschet-backup-${dateStamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
