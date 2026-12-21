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
import { monthKey, monthLabel } from "@/lib/stats";
import { todayDate, toISODate } from "@/lib/dates";
import type { OfflineContactType, OfflineSnapshot } from "@/lib/offlineSyncPure";

export const dynamic = "force-dynamic";

/**
 * Расширенный офлайн-снимок всех операционных данных кабинета для IndexedDB установленного PWA.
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
  const isOwner = u.role === "OWNER";

  const [
    clients,
    contracts,
    cashboxes,
    tariffs,
    blacklistRows,
    recentPayments,
    contactLogs,
    products,
    suppliers,
    applications,
    staffRows,
    salaryRows,
    reminderRows,
    auditRows,
    investorRows,
  ] = await Promise.all([
    prisma.client.findMany({
      where: clientScope(u),
      select: {
        id: true,
        fullName: true,
        phone: true,
        phone2: true,
        email: true,
        birthDate: true,
        workplace: true,
        monthlyIncome: true,
        telegramUsername: true,
        whatsappPhone: true,
        guarantor: true,
        notes: true,
        address: true,
        managerId: true,
        telegramChatId: true,
        createdAt: true,
        manager: { select: { name: true } },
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
        productDetails: true,
        status: true,
        price: true,
        purchasePrice: true,
        downPayment: true,
        markupBp: true,
        markup: true,
        markupBase: true,
        markupPeriod: true,
        tariffId: true,
        termMonths: true,
        startDate: true,
        firstDueDate: true,
        closedAt: true,
        notes: true,
        total: true,
        payoffDiscount: true,
        managerId: true,
        investorId: true,
        supplierId: true,
        client: { select: { fullName: true, phone: true } },
        manager: { select: { name: true } },
        investor: { select: { name: true } },
        supplier: { select: { name: true } },
        schedule: {
          select: { dueDate: true, amount: true, paidAmount: true },
          orderBy: { index: "asc" },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 2000,
    }),
    prisma.cashbox.findMany({
      where: cashboxScope(u),
      select: { id: true, name: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.tariff.findMany({
      where: { orgId: u.orgId, active: true },
      select: {
        id: true,
        name: true,
        minMonths: true,
        maxMonths: true,
        markupBp: true,
        period: true,
        base: true,
        minDownBp: true,
        isDefault: true,
        allowOverride: true,
      },
      orderBy: [{ isDefault: "desc" }, { minMonths: "asc" }],
    }),
    prisma.blacklistEntry.findMany({
      where: { orgId: u.orgId },
      select: { id: true, fullName: true, phone: true, reason: true, amountDue: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    prisma.payment.findMany({
      where: { orgId: u.orgId, contract: contractScope(u) },
      select: {
        id: true,
        contractId: true,
        cashboxId: true,
        amount: true,
        date: true,
        kind: true,
        note: true,
        contract: {
          select: { number: true, client: { select: { fullName: true } } },
        },
        cashbox: { select: { name: true } },
        user: { select: { name: true } },
      },
      orderBy: [{ date: "desc" }, { createdAt: "desc" }],
      take: 200,
    }),
    prisma.contactLog.findMany({
      where: { orgId: u.orgId, contract: contractScope(u) },
      select: {
        id: true,
        contractId: true,
        type: true,
        text: true,
        promiseDate: true,
        promiseAmount: true,
        createdAt: true,
        user: { select: { name: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 400,
    }),
    prisma.product.findMany({
      where: { orgId: u.orgId, active: true },
      select: {
        id: true,
        name: true,
        description: true,
        sku: true,
        purchasePrice: true,
        price: true,
        stock: true,
        inStorefront: true,
        active: true,
      },
      orderBy: { createdAt: "desc" },
      take: 500,
    }),
    financeAllowed
      ? prisma.supplier.findMany({
          where: { orgId: u.orgId, archived: false },
          select: { id: true, name: true, phone: true, notes: true },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
    prisma.application.findMany({
      where: { orgId: u.orgId },
      select: {
        id: true,
        source: true,
        status: true,
        fullName: true,
        phone: true,
        monthlyIncome: true,
        address: true,
        workplace: true,
        productName: true,
        price: true,
        downPayment: true,
        termMonths: true,
        markupBp: true,
        markup: true,
        monthly: true,
        score: true,
        note: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.user.findMany({
      where: { orgId: u.orgId },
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
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
    isOwner
      ? prisma.salaryAccrual.findMany({
          where: { orgId: u.orgId },
          select: {
            id: true,
            userId: true,
            type: true,
            period: true,
            daysWorked: true,
            amount: true,
            note: true,
            paidAt: true,
            approvedAt: true,
            user: { select: { name: true } },
          },
          orderBy: [{ period: "desc" }, { createdAt: "desc" }],
          take: 100,
        })
      : Promise.resolve([]),
    prisma.reminder.findMany({
      where: { orgId: u.orgId, contract: contractScope(u) },
      select: {
        id: true,
        contractId: true,
        kind: true,
        status: true,
        phone: true,
        text: true,
        forDate: true,
        createdAt: true,
        contract: { select: { number: true, client: { select: { fullName: true } } } },
      },
      orderBy: { createdAt: "desc" },
      take: 150,
    }),
    isOwner
      ? prisma.auditLog.findMany({
          where: { orgId: u.orgId },
          select: {
            id: true,
            action: true,
            entity: true,
            entityId: true,
            createdAt: true,
            user: { select: { name: true } },
          },
          orderBy: { createdAt: "desc" },
          take: 100,
        })
      : Promise.resolve([]),
    isOwner
      ? prisma.investor.findMany({
          where: { orgId: u.orgId, archived: false },
          select: {
            id: true,
            name: true,
            phone: true,
            email: true,
            profitShareBp: true,
            paused: true,
            autoReinvestProfit: true,
            autoReinvestReturns: true,
            notes: true,
          },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : Promise.resolve([]),
  ]);

  const cashboxIds = cashboxes.map((b) => b.id);
  const [sums, cashboxTxs, investorSums, supplierPaidSums] = await Promise.all([
    cashboxIds.length
      ? prisma.cashTransaction.groupBy({
          by: ["cashboxId"],
          where: { orgId: u.orgId, cashboxId: { in: cashboxIds } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    cashboxIds.length
      ? prisma.cashTransaction.findMany({
          where: { orgId: u.orgId, cashboxId: { in: cashboxIds } },
          select: {
            id: true,
            cashboxId: true,
            type: true,
            amount: true,
            category: true,
            note: true,
            date: true,
            investorId: true,
            supplierId: true,
            cashbox: { select: { name: true } },
          },
          orderBy: [{ date: "desc" }, { createdAt: "desc" }],
          take: 150,
        })
      : Promise.resolve([]),
    isOwner && investorRows.length
      ? prisma.cashTransaction.groupBy({
          by: ["investorId"],
          where: { orgId: u.orgId, investorId: { not: null } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
    financeAllowed && suppliers.length
      ? prisma.cashTransaction.groupBy({
          by: ["supplierId"],
          where: { orgId: u.orgId, supplierId: { not: null } },
          _sum: { amount: true },
        })
      : Promise.resolve([]),
  ]);

  const balanceByBox = new Map(sums.map((s) => [s.cashboxId, s._sum.amount ?? 0]));
  const investedByInv = new Map(
    investorSums
      .filter((s): s is typeof s & { investorId: string } => Boolean(s.investorId))
      .map((s) => [s.investorId, s._sum.amount ?? 0]),
  );
  const paidBySup = new Map(
    supplierPaidSums
      .filter((s): s is typeof s & { supplierId: string } => Boolean(s.supplierId))
      .map((s) => [s.supplierId, Math.abs(s._sum.amount ?? 0)]),
  );

  // Compute investor portfolio & supplier purchase totals from contracts
  const invPortfolio = new Map<string, { portfolio: number; count: number }>();
  const supPurchase = new Map<string, number>();
  for (const c of contracts) {
    if (c.supplierId && c.purchasePrice > 0) {
      supPurchase.set(c.supplierId, (supPurchase.get(c.supplierId) ?? 0) + c.purchasePrice);
    }
    if (c.investorId && c.status === "ACTIVE") {
      const info = overdueInfo(c.schedule, today);
      const cur = invPortfolio.get(c.investorId) ?? { portfolio: 0, count: 0 };
      cur.portfolio += info.remaining;
      cur.count += 1;
      invPortfolio.set(c.investorId, cur);
    }
  }

  // Last 12 months collected & net profit series (matching /dashboard BarChart)
  const monthKeys: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - i, 1));
    monthKeys.push(monthKey(d));
  }
  const monthMap = new Map(monthKeys.map((k) => [k, { collected: 0, margin: 0, expenses: 0 }]));
  const contractProfitRatio = new Map<string, number>();
  for (const c of contracts) {
    const effectiveTotal = Math.max(1, c.total - c.payoffDiscount);
    const totalProfit = c.markup + Math.max(0, c.price - c.purchasePrice);
    contractProfitRatio.set(c.id, totalProfit / effectiveTotal);
  }
  for (const p of recentPayments) {
    const k = monthKey(p.date);
    const bucket = monthMap.get(k);
    if (bucket) {
      bucket.collected += p.amount;
      bucket.margin += Math.round(p.amount * (contractProfitRatio.get(p.contractId) ?? 0));
    }
  }
  for (const t of cashboxTxs) {
    if (t.type !== "EXPENSE") continue;
    const k = monthKey(t.date);
    const bucket = monthMap.get(k);
    if (bucket) {
      bucket.expenses += Math.abs(t.amount);
    }
  }
  const monthlySeries = monthKeys.map((k) => {
    const b = monthMap.get(k)!;
    return {
      key: k,
      label: monthLabel(k),
      collected: b.collected,
      net: financeAllowed ? b.margin - b.expenses : 0,
    };
  });

  const defaultTariff = tariffs.find((t) => t.isDefault) ?? tariffs[0];

  const coreData = {
    orgId: u.orgId,
    user: { name: u.name, role: u.role },
    monthlySeries,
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
      email: u.org.email ?? null,
      legalName: u.org.legalName ?? null,
      inn: u.org.inn ?? null,
      kpp: u.org.kpp ?? null,
      ogrn: u.org.ogrn ?? null,
      legalAddress: u.org.legalAddress ?? null,
      bankName: u.org.bankName ?? null,
      bik: u.org.bik ?? null,
      checkingAccount: u.org.checkingAccount ?? null,
      corrAccount: u.org.corrAccount ?? null,
      signerName: u.org.signerName ?? null,
      signerTitle: u.org.signerTitle ?? null,
      plan: u.org.plan,
      subscriptionStatus: u.org.subscriptionStatus,
      code: u.org.code,
      storefrontEnabled: u.org.storefrontEnabled,
      storefrontTitle: u.org.storefrontTitle ?? null,
      storefrontText: u.org.storefrontText ?? null,
      investorMode: u.org.investorMode,
      investorDefaultShareBp: u.org.investorDefaultShareBp,
      scoringMinIncomeRatio: u.org.scoringMinIncomeRatio,
      remindersEnabled: u.org.remindersEnabled,
      reminderBeforeDays: u.org.reminderBeforeDays,
      overdueReminderEveryDays: u.org.overdueReminderEveryDays,
    },
    permissions: {
      canTakePayments: canTakePayments(u),
      canManageContracts: canManageContracts(u),
      canSeeFinance: financeAllowed,
      isOwner,
      blacklistEnabled: u.org.blacklistEnabled,
      whatsappConfigured: isEvolutionConfigured(),
      telegramBackupEnabled: Boolean(u.org.backupTelegramEnabled && u.org.backupTelegramChatId),
    },
    clients: clients.map((c) => ({
      id: c.id,
      fullName: c.fullName,
      phone: c.phone,
      phone2: c.phone2 ?? null,
      email: c.email ?? null,
      birthDate: c.birthDate ? toISODate(c.birthDate) : null,
      workplace: c.workplace ?? null,
      monthlyIncome: c.monthlyIncome ?? null,
      telegramUsername: c.telegramUsername ?? null,
      whatsappPhone: c.whatsappPhone ?? null,
      guarantor: c.guarantor ?? null,
      note: c.notes ?? null,
      address: c.address ?? null,
      managerId: c.managerId ?? null,
      managerName: c.manager?.name ?? null,
      telegramChatId: c.telegramChatId ?? null,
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
        productDetails: c.productDetails ?? null,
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
        firstDueDate: toISODate(c.firstDueDate),
        months: c.termMonths,
        downPayment: c.downPayment,
        price: c.price,
        ...(financeAllowed ? { purchasePrice: c.purchasePrice } : {}),
        markupBp: c.markupBp,
        markup: c.markup,
        markupBase: c.markupBase,
        markupPeriod: c.markupPeriod,
        tariffId: c.tariffId ?? null,
        managerId: c.managerId ?? null,
        managerName: c.manager?.name ?? null,
        ...(isOwner ? { investorId: c.investorId ?? null, investorName: c.investor?.name ?? null } : {}),
        ...(financeAllowed ? { supplierId: c.supplierId ?? null, supplierName: c.supplier?.name ?? null } : {}),
        payoffDiscount: c.payoffDiscount,
        closedAt: c.closedAt ? c.closedAt.toISOString() : null,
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
      cashboxName: t.cashbox?.name ?? null,
      type: t.type,
      amount: t.amount,
      category: t.category ?? null,
      note: t.note ?? null,
      date: toISODate(t.date),
      investorId: t.investorId ?? null,
      supplierId: t.supplierId ?? null,
    })),
    blacklist: blacklistRows.map((b) => ({
      id: b.id,
      fullName: b.fullName ?? null,
      phone: b.phone ?? null,
      reason: b.reason,
      amountDue: b.amountDue ?? null,
      createdAt: b.createdAt.toISOString(),
    })),
    recentPayments: recentPayments.map((p) => ({
      id: p.id,
      contractId: p.contractId,
      contractNumber: p.contract.number,
      clientName: p.contract.client.fullName,
      amount: p.amount,
      date: toISODate(p.date),
      cashboxId: p.cashboxId ?? null,
      cashboxName: p.cashbox?.name ?? null,
      userName: p.user?.name ?? null,
      kind: p.kind,
      note: p.note ?? null,
    })),
    contacts: contactLogs.map((c) => ({
      id: c.id,
      contractId: c.contractId,
      type: c.type as OfflineContactType,
      text: c.text ?? null,
      promiseDate: c.promiseDate ? toISODate(c.promiseDate) : null,
      promiseAmount: c.promiseAmount ?? null,
      userName: c.user?.name ?? null,
      createdAt: c.createdAt.toISOString(),
    })),
    investors: investorRows.map((inv) => {
      const p = invPortfolio.get(inv.id) ?? { portfolio: 0, count: 0 };
      return {
        id: inv.id,
        name: inv.name,
        phone: inv.phone ?? null,
        email: inv.email ?? null,
        profitShareBp: inv.profitShareBp,
        paused: inv.paused,
        autoReinvestProfit: inv.autoReinvestProfit,
        autoReinvestReturns: inv.autoReinvestReturns,
        notes: inv.notes ?? null,
        invested: investedByInv.get(inv.id) ?? 0,
        activePortfolio: p.portfolio,
        contractsCount: p.count,
      };
    }),
    products: products.map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description ?? null,
      sku: p.sku ?? null,
      ...(financeAllowed ? { purchasePrice: p.purchasePrice } : {}),
      price: p.price,
      stock: p.stock,
      inStorefront: p.inStorefront,
      active: p.active,
    })),
    suppliers: suppliers.map((s) => ({
      id: s.id,
      name: s.name,
      phone: s.phone ?? null,
      notes: s.notes ?? null,
      debt: Math.max(0, (supPurchase.get(s.id) ?? 0) - (paidBySup.get(s.id) ?? 0)),
    })),
    applications: applications.map((a) => ({
      id: a.id,
      source: a.source,
      status: a.status,
      fullName: a.fullName,
      phone: a.phone,
      monthlyIncome: a.monthlyIncome ?? null,
      address: a.address ?? null,
      workplace: a.workplace ?? null,
      productName: a.productName,
      price: a.price,
      downPayment: a.downPayment,
      termMonths: a.termMonths,
      markupBp: a.markupBp,
      markup: a.markup,
      monthly: a.monthly,
      score: a.score ?? null,
      note: a.note ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
    staff: staffRows.map((s) => ({
      id: s.id,
      name: s.name,
      email: s.email,
      phone: s.phone ?? null,
      role: s.role,
      seeAllClients: s.seeAllClients,
      canDelete: s.canDelete,
      monthlySalary: isOwner ? s.monthlySalary : 0,
      active: s.active,
      createdAt: s.createdAt.toISOString(),
    })),
    salaries: salaryRows.map((s) => ({
      id: s.id,
      userId: s.userId,
      userName: s.user.name,
      type: s.type,
      period: toISODate(s.period),
      daysWorked: s.daysWorked ?? null,
      amount: s.amount,
      note: s.note ?? null,
      paidAt: s.paidAt ? s.paidAt.toISOString() : null,
      approvedAt: s.approvedAt ? s.approvedAt.toISOString() : null,
    })),
    reminders: reminderRows.map((r) => ({
      id: r.id,
      contractId: r.contractId,
      contractNumber: r.contract.number,
      clientName: r.contract.client.fullName,
      kind: r.kind,
      status: r.status,
      phone: r.phone,
      text: r.text,
      forDate: toISODate(r.forDate),
      createdAt: r.createdAt.toISOString(),
    })),
    auditLogs: auditRows.map((a) => ({
      id: a.id,
      userName: a.user?.name ?? null,
      action: a.action,
      entity: a.entity,
      entityId: a.entityId ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
    tariffs: tariffs.map((t) => ({
      id: t.id,
      name: t.name,
      minMonths: t.minMonths,
      maxMonths: t.maxMonths,
      markupBp: t.markupBp,
      period: t.period,
      base: t.base,
      minDownBp: t.minDownBp,
      isDefault: t.isDefault,
      allowOverride: t.allowOverride,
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
