import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { clientScope, contractScope, cashboxScope, canTakePayments } from "@/lib/access";
import { overdueInfo } from "@/lib/money";
import { todayDate, toISODate } from "@/lib/dates";
import type { OfflineSnapshot } from "@/lib/offlineSyncPure";

export const dynamic = "force-dynamic";

/**
 * Компактный офлайн-снимок операционных данных для IndexedDB на устройстве.
 * Поддерживает ETag / 304 Not Modified для экономии мобильного трафика.
 * СТРОГО БЕЗ паспортных данных, адресов, фото, дат рождения и учётных данных.
 */
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }

  const today = todayDate();

  const [clients, contracts, cashboxes] = await Promise.all([
    prisma.client.findMany({
      where: clientScope(u),
      select: {
        id: true,
        fullName: true,
        phone: true,
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
    prisma.contract.findMany({
      where: { ...contractScope(u), status: { in: ["ACTIVE", "CLOSED"] } },
      select: {
        id: true,
        number: true,
        clientId: true,
        productName: true,
        status: true,
        total: true,
        payoffDiscount: true,
        client: {
          select: {
            fullName: true,
            phone: true,
          },
        },
        schedule: {
          select: {
            dueDate: true,
            amount: true,
            paidAmount: true,
          },
          orderBy: { index: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
    prisma.cashbox.findMany({
      where: cashboxScope(u),
      select: {
        id: true,
        name: true,
      },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  const cashboxIds = cashboxes.map((b) => b.id);
  const sums = cashboxIds.length
    ? await prisma.cashTransaction.groupBy({
        by: ["cashboxId"],
        where: { orgId: u.orgId, cashboxId: { in: cashboxIds } },
        _sum: { amount: true },
      })
    : [];
  const balanceByBox = new Map(sums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));

  const coreData = {
    orgId: u.orgId,
    orgName: u.org.name,
    canTakePayments: canTakePayments(u),
    clients: clients.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
    })),
    contracts: contracts.map((c) => {
      const info = overdueInfo(c.schedule, today);
      const totalAmount = Math.max(0, c.total - c.payoffDiscount);
      const remainingAmount = c.status === "ACTIVE" ? info.remaining : 0;
      const paidAmount = Math.max(0, totalAmount - remainingAmount);
      const monthlyPayment = c.schedule[0]?.amount ?? info.nextDue?.amount ?? 0;
      const nextDueDate = info.nextDue
        ? toISODate(info.nextDue.dueDate)
        : info.oldestDue
          ? toISODate(info.oldestDue)
          : null;
      const nextDueAmount = info.nextDue
        ? info.nextDue.amount
        : info.overdueAmount > 0
          ? info.overdueAmount
          : 0;

      return {
        id: c.id,
        number: c.number,
        clientId: c.clientId,
        clientName: c.client.fullName,
        clientPhone: c.client.phone,
        productName: c.productName,
        status: c.status,
        totalAmount,
        paidAmount,
        remainingAmount,
        monthlyPayment,
        nextDueDate,
        nextDueAmount,
        isOverdue: c.status === "ACTIVE" && info.overdueAmount > 0,
        overdueAmount: c.status === "ACTIVE" ? info.overdueAmount : 0,
        daysOverdue: c.status === "ACTIVE" ? info.overdueDays : 0,
      };
    }),
    cashboxes: cashboxes.map((b) => ({
      id: b.id,
      name: b.name,
      balance: balanceByBox.get(b.id) ?? 0,
    })),
  };

  const etag = '"' + createHash("sha256").update(JSON.stringify(coreData)).digest("base64url").slice(0, 32) + '"';
  const ifNoneMatch = req.headers.get("if-none-match");
  if (ifNoneMatch && ifNoneMatch.replace(/^W\//, "") === etag) {
    return new NextResponse(null, {
      status: 304,
      headers: {
        ETag: etag,
        "Cache-Control": "no-cache",
      },
    });
  }

  const payload: OfflineSnapshot = {
    ...coreData,
    syncedAt: new Date().toISOString(),
  };

  return NextResponse.json(payload, {
    headers: {
      ETag: etag,
      "Cache-Control": "no-cache",
    },
  });
}
