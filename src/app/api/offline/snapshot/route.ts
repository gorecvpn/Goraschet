import { createHash } from "crypto";
import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import {
  clientScope,
  contractScope,
  cashboxScope,
  canTakePayments,
  canManageContracts,
  canSeeFinance,
} from "@/lib/access";
import { isEvolutionConfigured } from "@/lib/evolutionApi";
import { overdueInfo } from "@/lib/money";
import { todayDate, toISODate } from "@/lib/dates";
import type { OfflineSnapshot } from "@/lib/offlineSyncPure";

export const dynamic = "force-dynamic";

/**
 * Расширенный офлайн-снимок операционных данных для IndexedDB установленного PWA.
 * Поддерживает ETag / 304 Not Modified.
 * СТРОГО БЕЗ паролей, хэшей, токенов, паспортных данных, фото и секретных ключей.
 */
export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json(
      { error: "Необходима авторизация" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  const today = todayDate();
  const financeAllowed = canSeeFinance(u);

  const [clients, contracts, cashboxes, defaultTariff, blacklistRows, recentPayments] =
    await Promise.all([
      prisma.client.findMany({
        where: clientScope(u),
        select: {
          id: true,
          fullName: true,
          phone: true,
          notes: true,
          address: true,
          createdAt: true,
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
          price: true,
          purchasePrice: true,
          downPayment: true,
          markupBp: true,
          markup: true,
          markupBase: true,
          termMonths: true,
          startDate: true,
          notes: true,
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
      prisma.tariff.findFirst({
        where: { orgId: u.orgId, active: true },
        orderBy: [{ isDefault: "desc" }, { id: "asc" }],
        select: { markupBp: true },
      }),
      prisma.blacklistEntry.findMany({
        where: { orgId: u.orgId },
        select: {
          id: true,
          fullName: true,
          phone: true,
          reason: true,
          createdAt: true,
        },
        orderBy: { createdAt: "desc" },
        take: 500,
      }),
      prisma.payment.findMany({
        where: {
          orgId: u.orgId,
          contract: contractScope(u),
        },
        select: {
          id: true,
          contractId: true,
          amount: true,
          date: true,
          kind: true,
          contract: {
            select: {
              number: true,
              client: { select: { fullName: true } },
            },
          },
          cashbox: {
            select: { name: true },
          },
        },
        orderBy: [{ date: "desc" }, { createdAt: "desc" }],
        take: 50,
      }),
    ]);

  const cashboxIds = cashboxes.map((b) => b.id);
  const [sums, cashboxTxs] = cashboxIds.length
    ? await Promise.all([
        prisma.cashTransaction.groupBy({
          by: ["cashboxId"],
          where: { orgId: u.orgId, cashboxId: { in: cashboxIds } },
          _sum: { amount: true },
        }),
        prisma.cashTransaction.findMany({
          where: { orgId: u.orgId, cashboxId: { in: cashboxIds } },
          select: {
            id: true,
            cashboxId: true,
            type: true,
            amount: true,
            note: true,
            date: true,
          },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 50,
        }),
      ])
    : [[], []];

  const balanceByBox = new Map(sums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));

  const coreData = {
    orgId: u.orgId,
    orgName: u.org.name,
    canTakePayments: canTakePayments(u),
    org: {
      id: u.org.id,
      name: u.org.name,
      contractPrefix: u.org.contractPrefix,
      defaultMarkupBp: defaultTariff?.markupBp ?? 1500,
      roundTo: u.org.roundTo,
      city: u.org.contractCity ?? null,
      phone: u.org.phone ?? null,
      legalName: u.org.legalName ?? null,
    },
    permissions: {
      canTakePayments: canTakePayments(u),
      canManageContracts: canManageContracts(u),
      canSeeFinance: financeAllowed,
      isOwner: u.role === "OWNER",
      blacklistEnabled: u.org.blacklistEnabled,
      whatsappConfigured: isEvolutionConfigured(),
      telegramBackupEnabled: Boolean(u.org.backupTelegramEnabled && u.org.backupTelegramChatId),
    },
    clients: clients.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      note: c.notes ?? null,
      address: c.address ?? null,
      createdAt: c.createdAt.toISOString(),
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
        startDate: toISODate(c.startDate),
        months: c.termMonths,
        downPayment: c.downPayment,
        price: c.price,
        ...(financeAllowed ? { purchasePrice: c.purchasePrice } : {}),
        markupBp: c.markupBp,
        markup: c.markup,
        markupBase: c.markupBase,
        note: c.notes ?? null,
        schedule: c.schedule.map((s) => ({
          dueDate: toISODate(s.dueDate),
          amount: s.amount,
          paidAmount: s.paidAmount,
        })),
      };
    }),
    cashboxes: cashboxes.map((b) => ({
      id: b.id,
      name: b.name,
      balance: balanceByBox.get(b.id) ?? 0,
    })),
    cashboxTransactions: cashboxTxs.map((t) => ({
      id: t.id,
      cashboxId: t.cashboxId,
      type: t.type,
      amount: t.amount,
      note: t.note ?? null,
      date: toISODate(t.date),
    })),
    blacklist: blacklistRows.map((b) => ({
      id: b.id,
      fullName: b.fullName ?? null,
      phone: b.phone ?? null,
      reason: b.reason,
      createdAt: b.createdAt.toISOString(),
    })),
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      contractId: p.contractId,
      contractNumber: p.contract.number,
      clientName: p.contract.client.fullName,
      amount: p.amount,
      date: toISODate(p.date),
      cashboxName: p.cashbox?.name ?? null,
      kind: p.kind,
    })),
  };

  const etag =
    '"' + createHash("sha256").update(JSON.stringify(coreData)).digest("base64url").slice(0, 32) + '"';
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
