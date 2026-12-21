import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import {
  canTakePayments,
  canManageContracts,
  canSeeFinance,
  clientScope,
  contractScope,
  cashboxScope,
} from "@/lib/access";
import { addPayment } from "@/lib/payments";
import { audit } from "@/lib/audit";
import { parseDate } from "@/lib/dates";
import { calcContract, generateSchedule } from "@/lib/money";
import { normalizePhone } from "@/lib/normalize";
import { sendEvolutionText } from "@/lib/evolutionApi";
import { sendOrgBackupToTelegram } from "@/lib/backup";
import {
  addOneMonthIso,
  resolveLocalId,
  type OfflineSyncResultItem,
} from "@/lib/offlineSyncPure";

export const dynamic = "force-dynamic";

const ISO_DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

const BaseOp = {
  opId: z.string().trim().min(1).max(128),
  createdAt: z.string().min(1).max(64),
};

const PaymentOpSchema = z.object({
  ...BaseOp,
  type: z.literal("payment"),
  payload: z.object({
    contractId: z.string().trim().min(1).max(128),
    cashboxId: z.string().trim().min(1).max(128),
    amount: z.number().int().positive(),
    paidAt: ISO_DATE,
    comment: z.string().max(500).optional(),
  }),
});

const ClientCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("client_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    fullName: z.string().trim().min(2).max(200),
    phone: z.string().trim().min(5).max(40),
    phone2: z.string().max(40).optional(),
    birthDate: ISO_DATE.optional(),
    workplace: z.string().max(300).optional(),
    guarantor: z.string().max(300).optional(),
    managerId: z.string().max(128).optional(),
    email: z.string().max(200).optional(),
    monthlyIncome: z.number().int().min(0).optional(),
    telegramChatId: z.string().max(64).optional(),
    telegramUsername: z.string().max(100).optional(),
    whatsappPhone: z.string().max(40).optional(),
    passport: z.string().max(64).optional(),
    passportIssued: z.string().max(300).optional(),
    passportIssuedAt: z.string().max(16).optional(),
    note: z.string().max(1000).optional(),
    address: z.string().max(500).optional(),
  }),
});

const ClientUpdateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("client_update"),
  payload: z.object({
    clientId: z.string().trim().min(1).max(128),
    fullName: z.string().trim().min(2).max(200).optional(),
    phone: z.string().trim().min(5).max(40).optional(),
    phone2: z.string().max(40).optional(),
    birthDate: z.string().max(16).optional(),
    workplace: z.string().max(300).optional(),
    guarantor: z.string().max(300).optional(),
    managerId: z.string().max(128).optional(),
    telegramChatId: z.string().max(64).optional(),
    passport: z.string().max(64).optional(),
    passportIssued: z.string().max(300).optional(),
    note: z.string().max(1000).optional(),
    address: z.string().max(500).optional(),
  }),
});

const ContractCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("contract_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    clientId: z.string().trim().min(1).max(128),
    productName: z.string().trim().min(1).max(250),
    productDetails: z.string().max(1000).optional(),
    productId: z.string().max(128).optional(),
    price: z.number().int().positive(),
    purchasePrice: z.number().int().min(0).optional(),
    downPayment: z.number().int().min(0),
    markupBp: z.number().int().min(0).max(100000),
    months: z.number().int().min(1).max(120),
    markupBase: z.enum(["REMAINDER", "PRICE"]).default("REMAINDER"),
    markupPeriod: z.enum(["TERM", "MONTH"]).optional(),
    tariffId: z.string().max(128).optional(),
    startDate: ISO_DATE,
    firstDueDate: ISO_DATE.optional(),
    cashboxId: z.string().trim().max(128).optional(),
    managerId: z.string().max(128).optional(),
    investorId: z.string().max(128).optional(),
    supplierId: z.string().max(128).optional(),
    purchaseFromCash: z.boolean().optional(),
    purchaseCashboxId: z.string().max(128).optional(),
    migratedPaid: z.number().int().min(0).optional(),
    note: z.string().max(1000).optional(),
    markupOverride: z.number().int().min(0).optional(),
    roundTo: z.number().int().min(1).max(100000).optional(),
    scheduleMode: z.enum(["LAST", "EQUAL"]).optional(),
    intervalDays: z.number().int().min(1).max(365).optional(),
    items: z.array(z.object({ name: z.string().max(250), quantity: z.number().int().min(1), price: z.number().int().min(0) })).max(50).optional(),
    guarantors: z.array(z.object({ fullName: z.string().max(200), phone: z.string().max(40), relation: z.string().max(100).nullable().optional() })).max(5).optional(),
  }),
});

const CashboxTxOpSchema = z.object({
  ...BaseOp,
  type: z.literal("cashbox_tx"),
  payload: z.object({
    cashboxId: z.string().trim().min(1).max(128),
    direction: z.enum(["IN", "OUT"]),
    amount: z.number().int().positive(),
    date: ISO_DATE,
    category: z.string().max(120).optional(),
    note: z.string().max(500).optional(),
  }),
});

const BlacklistAddOpSchema = z.object({
  ...BaseOp,
  type: z.literal("blacklist_add"),
  payload: z.object({
    fullName: z.string().max(200).optional(),
    phone: z.string().trim().min(5).max(40),
    reason: z.string().trim().min(2).max(500),
    amountDue: z.number().int().min(0).optional(),
  }),
});

const WhatsappReminderOpSchema = z.object({
  ...BaseOp,
  type: z.literal("whatsapp_reminder"),
  payload: z.object({
    contractId: z.string().max(128).optional(),
    clientPhone: z.string().trim().min(5).max(40),
    clientName: z.string().max(200).optional(),
    text: z.string().trim().min(1).max(2000),
  }),
});

const TelegramBackupOpSchema = z.object({
  ...BaseOp,
  type: z.literal("telegram_backup"),
  payload: z.object({
    requestedAt: z.string().min(1).max(64),
  }),
});

const DebtorContactOpSchema = z.object({
  ...BaseOp,
  type: z.literal("debtor_contact"),
  payload: z.object({
    contractId: z.string().trim().min(1).max(128),
    type: z.enum(["CALL", "MESSAGE", "VISIT", "PROMISE", "NOTE"]),
    text: z.string().max(1000).optional(),
    promiseDate: ISO_DATE.optional(),
    promiseAmount: z.number().int().positive().optional(),
  }),
});

const ProductCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("product_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    name: z.string().trim().min(1).max(250),
    price: z.number().int().positive(),
    purchasePrice: z.number().int().min(0).optional(),
    sku: z.string().max(100).optional(),
    stock: z.number().int().min(0).nullable().optional(),
    description: z.string().max(1000).optional(),
    inStorefront: z.boolean().optional(),
  }),
});

const SupplierCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("supplier_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    name: z.string().trim().min(1).max(200),
    phone: z.string().max(40).optional(),
    notes: z.string().max(1000).optional(),
  }),
});

const ApplicationCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("application_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    fullName: z.string().trim().min(2).max(200),
    phone: z.string().trim().min(5).max(40),
    productName: z.string().trim().min(1).max(250),
    price: z.number().int().positive(),
    downPayment: z.number().int().min(0),
    termMonths: z.number().int().min(1).max(120),
    markupBp: z.number().int().min(0).max(100000).optional(),
    monthlyIncome: z.number().int().min(0).optional(),
    address: z.string().max(500).optional(),
    workplace: z.string().max(300).optional(),
    note: z.string().max(1000).optional(),
  }),
});

const InvestorCreateOpSchema = z.object({
  ...BaseOp,
  type: z.literal("investor_create"),
  payload: z.object({
    localId: z.string().trim().min(1).max(128),
    name: z.string().trim().min(2).max(200),
    phone: z.string().max(40).optional(),
    email: z.string().max(200).optional(),
    profitShareBp: z.number().int().min(0).max(10000),
    notes: z.string().max(1000).optional(),
    autoReinvestProfit: z.boolean().optional(),
    autoReinvestReturns: z.boolean().optional(),
  }),
});

const OpSchema = z.discriminatedUnion("type", [
  PaymentOpSchema,
  ClientCreateOpSchema,
  ClientUpdateOpSchema,
  ContractCreateOpSchema,
  CashboxTxOpSchema,
  BlacklistAddOpSchema,
  WhatsappReminderOpSchema,
  TelegramBackupOpSchema,
  DebtorContactOpSchema,
  ProductCreateOpSchema,
  SupplierCreateOpSchema,
  ApplicationCreateOpSchema,
  InvestorCreateOpSchema,
]);

const SyncBodySchema = z
  .object({
    ops: z.array(OpSchema).max(200).optional(),
    operations: z.array(OpSchema).max(200).optional(),
  })
  .refine((d) => Array.isArray(d.ops) || Array.isArray(d.operations), {
    message: "Ожидается массив ops",
  });

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json(
      { error: "Необходима авторизация" },
      { status: 401, headers: { "Cache-Control": "no-store" } },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  }

  const parsed = SyncBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Некорректный формат очереди синхронизации", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const rawOps = parsed.data.ops ?? parsed.data.operations ?? [];
  const ops = [...rawOps].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const results: OfflineSyncResultItem[] = [];
  const clientIdMap = new Map<string, string>();
  const contractIdMap = new Map<string, string>();
  const productIdMap = new Map<string, string>();
  const supplierIdMap = new Map<string, string>();
  const investorIdMap = new Map<string, string>();

  for (const op of ops) {
    try {
      if (op.type === "payment") {
        if (!canTakePayments(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для приёма оплат" });
          continue;
        }
        const existing = await prisma.payment.findUnique({
          where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
          select: { id: true },
        });
        if (existing) {
          results.push({ opId: op.opId, status: "duplicate", paymentId: existing.id, entityId: existing.id });
          continue;
        }
        const resolvedContractId = resolveLocalId(op.payload.contractId, contractIdMap);
        const paidDate = parseDate(op.payload.paidAt);
        const payment = await addPayment(u, {
          contractId: resolvedContractId,
          cashboxId: op.payload.cashboxId,
          amount: op.payload.amount,
          date: paidDate,
          note: op.payload.comment?.trim() || null,
          clientOpId: op.opId,
          offlineSync: { clientCreatedAt: op.createdAt },
        });
        results.push({ opId: op.opId, status: "applied", paymentId: payment.id, entityId: payment.id });
      } else if (op.type === "client_create") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для создания клиента" });
          continue;
        }
        const existing = await prisma.client.findUnique({
          where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
          select: { id: true },
        });
        if (existing) {
          clientIdMap.set(op.payload.localId, existing.id);
          results.push({ opId: op.opId, status: "duplicate", entityId: existing.id, localId: op.payload.localId });
          continue;
        }
        const assignedManager =
          u.role === "MANAGER"
            ? u.id
            : op.payload.managerId?.trim() || null;
        const created = await prisma.client.create({
          data: {
            orgId: u.orgId,
            fullName: op.payload.fullName,
            phone: normalizePhone(op.payload.phone) || op.payload.phone,
            phone2: op.payload.phone2?.trim() ? normalizePhone(op.payload.phone2) || op.payload.phone2.trim() : null,
            email: op.payload.email?.trim() || null,
            birthDate: op.payload.birthDate ? parseDate(op.payload.birthDate) : null,
            workplace: op.payload.workplace?.trim() || null,
            monthlyIncome: op.payload.monthlyIncome ?? null,
            guarantor: op.payload.guarantor?.trim() || null,
            telegramChatId: op.payload.telegramChatId?.trim() || null,
            telegramUsername: op.payload.telegramUsername?.trim() || null,
            whatsappPhone: op.payload.whatsappPhone?.trim() ? normalizePhone(op.payload.whatsappPhone) || op.payload.whatsappPhone.trim() : null,
            passport: op.payload.passport?.trim() || null,
            passportIssued: op.payload.passportIssued?.trim() || null,
            passportIssuedAt: op.payload.passportIssuedAt?.trim() ? parseDate(op.payload.passportIssuedAt.trim()) : null,
            notes: op.payload.note?.trim() || null,
            address: op.payload.address?.trim() || null,
            managerId: assignedManager,
            clientOpId: op.opId,
          },
          select: { id: true, fullName: true },
        });
        clientIdMap.set(op.payload.localId, created.id);
        await audit(u, "client.create", "client", created.id, {
          fullName: created.fullName,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      } else if (op.type === "client_update") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для изменения клиента" });
          continue;
        }
        const resolvedClientId = resolveLocalId(op.payload.clientId, clientIdMap);
        const target = await prisma.client.findFirst({
          where: { id: resolvedClientId, ...clientScope(u) },
          select: { id: true },
        });
        if (!target) {
          results.push({ opId: op.opId, status: "error", error: "Клиент не найден" });
          continue;
        }
        await prisma.client.update({
          where: { id: target.id },
          data: {
            ...(op.payload.fullName !== undefined ? { fullName: op.payload.fullName } : {}),
            ...(op.payload.phone !== undefined
              ? { phone: normalizePhone(op.payload.phone) || op.payload.phone }
              : {}),
            ...(op.payload.phone2 !== undefined
              ? { phone2: op.payload.phone2.trim() ? normalizePhone(op.payload.phone2) || op.payload.phone2.trim() : null }
              : {}),
            ...(op.payload.birthDate !== undefined
              ? { birthDate: op.payload.birthDate.trim() ? parseDate(op.payload.birthDate.trim()) : null }
              : {}),
            ...(op.payload.workplace !== undefined ? { workplace: op.payload.workplace.trim() || null } : {}),
            ...(op.payload.guarantor !== undefined ? { guarantor: op.payload.guarantor.trim() || null } : {}),
            ...(op.payload.telegramChatId !== undefined
              ? { telegramChatId: op.payload.telegramChatId.trim() || null }
              : {}),
            ...(op.payload.passport !== undefined ? { passport: op.payload.passport.trim() || null } : {}),
            ...(op.payload.passportIssued !== undefined
              ? { passportIssued: op.payload.passportIssued.trim() || null }
              : {}),
            ...(op.payload.managerId !== undefined && u.role === "OWNER"
              ? { managerId: op.payload.managerId.trim() || null }
              : {}),
            ...(op.payload.note !== undefined ? { notes: op.payload.note.trim() || null } : {}),
            ...(op.payload.address !== undefined ? { address: op.payload.address.trim() || null } : {}),
          },
        });
        await audit(u, "client.update", "client", target.id, {
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: target.id });
      } else if (op.type === "contract_create") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для оформления договора" });
          continue;
        }
        const existing = await prisma.contract.findUnique({
          where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
          select: { id: true },
        });
        if (existing) {
          contractIdMap.set(op.payload.localId, existing.id);
          results.push({ opId: op.opId, status: "duplicate", entityId: existing.id, localId: op.payload.localId });
          continue;
        }
        const resolvedClientId = resolveLocalId(op.payload.clientId, clientIdMap);
        const client = await prisma.client.findFirst({
          where: { id: resolvedClientId, ...clientScope(u) },
          select: { id: true },
        });
        if (!client) {
          results.push({ opId: op.opId, status: "error", error: "Клиент для договора не найден" });
          continue;
        }
        const cashboxId = op.payload.cashboxId?.trim() || null;
        if (op.payload.downPayment > 0 && !cashboxId) {
          results.push({ opId: op.opId, status: "error", error: "Выберите кассу для первого взноса" });
          continue;
        }
        if (cashboxId) {
          const box = await prisma.cashbox.findFirst({
            where: { id: cashboxId, ...cashboxScope(u) },
            select: { id: true },
          });
          if (!box) {
            results.push({ opId: op.opId, status: "error", error: "Касса недоступна" });
            continue;
          }
        }

        const roundTo = op.payload.roundTo ?? u.org.roundTo ?? 100;
        const markupPeriod = op.payload.markupPeriod ?? "TERM";
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.months,
          markupBp: op.payload.markupBp,
          period: markupPeriod,
          base: op.payload.markupBase,
          markupOverride: op.payload.markupOverride ?? null,
          mode: op.payload.scheduleMode,
          roundTo,
          intervalDays: op.payload.intervalDays ?? null,
        });
        const startDate = parseDate(op.payload.startDate);
        const firstDueIso = op.payload.firstDueDate || addOneMonthIso(op.payload.startDate);
        const firstDueDate = parseDate(firstDueIso);
        const schedule = generateSchedule(calc.financed, op.payload.months, firstDueDate, roundTo, op.payload.intervalDays ?? null);
        const purchasePrice = canSeeFinance(u) ? (op.payload.purchasePrice ?? 0) : 0;
        const resolvedInvestorId =
          u.role === "OWNER" && op.payload.investorId?.trim()
            ? resolveLocalId(op.payload.investorId.trim(), investorIdMap)
            : null;
        const resolvedSupplierId =
          canSeeFinance(u) && op.payload.supplierId?.trim()
            ? resolveLocalId(op.payload.supplierId.trim(), supplierIdMap)
            : null;
        const resolvedProductId = op.payload.productId?.trim()
          ? resolveLocalId(op.payload.productId.trim(), productIdMap)
          : null;
        const assignedManager =
          u.role === "MANAGER"
            ? u.id
            : op.payload.managerId?.trim() || null;

        let migRem = Math.min(calc.financed, Math.max(0, op.payload.migratedPaid ?? 0));
        const scheduleRows = schedule.map((s) => {
          const paid = Math.min(s.amount, migRem);
          migRem -= paid;
          return { index: s.index, dueDate: s.dueDate, amount: s.amount, paidAmount: paid };
        });

        const created = await prisma.$transaction(async (tx) => {
          const orgRow = await tx.organization.update({
            where: { id: u.orgId },
            data: { nextContractNumber: { increment: 1 } },
            select: { nextContractNumber: true },
          });
          const number = orgRow.nextContractNumber - 1;
          const contract = await tx.contract.create({
            data: {
              orgId: u.orgId,
              number,
              clientId: client.id,
              managerId: assignedManager,
              investorId: resolvedInvestorId,
              supplierId: resolvedSupplierId,
              intervalDays: op.payload.intervalDays ?? null,
              tariffId: op.payload.tariffId?.trim() || null,
              markupPeriod,
              markupBase: op.payload.markupBase,
              productName: op.payload.productName,
              productDetails: op.payload.productDetails?.trim() || null,
              items: op.payload.items ?? [],
              guarantors: (op.payload.guarantors ?? []).map((g) => ({
                fullName: g.fullName,
                phone: normalizePhone(g.phone) || g.phone,
                relation: g.relation ?? null,
                passport: null,
              })),
              purchasePrice,
              price: op.payload.price,
              downPayment: op.payload.downPayment,
              markupBp: op.payload.markupBp,
              markup: calc.markup,
              total: calc.total,
              termMonths: op.payload.months,
              startDate,
              firstDueDate,
              notes: op.payload.note?.trim() || null,
              clientOpId: op.opId,
              schedule: { create: scheduleRows },
            },
            select: { id: true, number: true },
          });

          if (op.payload.downPayment > 0 && cashboxId) {
            const dp = await tx.payment.create({
              data: {
                orgId: u.orgId,
                contractId: contract.id,
                cashboxId,
                userId: u.id,
                kind: "DOWN_PAYMENT",
                amount: op.payload.downPayment,
                date: startDate,
                note: "Первый взнос (офлайн)",
              },
            });
            await tx.cashTransaction.create({
              data: {
                orgId: u.orgId,
                cashboxId,
                type: "PAYMENT",
                amount: op.payload.downPayment,
                date: startDate,
                note: `Первый взнос по договору №${contract.number}`,
                paymentId: dp.id,
                userId: u.id,
              },
            });
          }

          if (
            canSeeFinance(u) &&
            op.payload.purchaseFromCash &&
            purchasePrice > 0 &&
            op.payload.purchaseCashboxId?.trim()
          ) {
            const pBox = await tx.cashbox.findFirst({
              where: { id: op.payload.purchaseCashboxId.trim(), ...cashboxScope(u) },
              select: { id: true },
            });
            if (pBox) {
              await tx.cashTransaction.create({
                data: {
                  orgId: u.orgId,
                  cashboxId: pBox.id,
                  type: "PURCHASE",
                  amount: -purchasePrice,
                  date: startDate,
                  note: `Закупка по договору №${contract.number}: ${op.payload.productName}`,
                  userId: u.id,
                },
              });
            }
          }

          if (resolvedProductId) {
            await tx.product.updateMany({
              where: { id: resolvedProductId, orgId: u.orgId, stock: { gt: 0 } },
              data: { stock: { decrement: 1 } },
            });
          }

          return contract;
        });

        contractIdMap.set(op.payload.localId, created.id);
        await audit(u, "contract.create", "contract", created.id, {
          number: created.number,
          productName: op.payload.productName,
          total: calc.total,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      } else if (op.type === "cashbox_tx") {
        if (!canTakePayments(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для операций по кассе" });
          continue;
        }
        const existing = await prisma.cashTransaction.findUnique({
          where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
          select: { id: true },
        });
        if (existing) {
          results.push({ opId: op.opId, status: "duplicate", entityId: existing.id });
          continue;
        }
        const box = await prisma.cashbox.findFirst({
          where: { id: op.payload.cashboxId, ...cashboxScope(u) },
          select: { id: true, name: true },
        });
        if (!box) {
          results.push({ opId: op.opId, status: "error", error: "Касса недоступна" });
          continue;
        }
        const isIn = op.payload.direction === "IN";
        if (isIn && u.role !== "OWNER") {
          results.push({ opId: op.opId, status: "error", error: "Внесение в кассу доступно только владельцу" });
          continue;
        }
        const signedAmount = isIn ? op.payload.amount : -op.payload.amount;
        const txRow = await prisma.cashTransaction.create({
          data: {
            orgId: u.orgId,
            cashboxId: box.id,
            type: isIn ? "DEPOSIT" : "EXPENSE",
            amount: signedAmount,
            date: parseDate(op.payload.date),
            category: op.payload.category?.trim() || null,
            note: op.payload.note?.trim() || null,
            userId: u.id,
            clientOpId: op.opId,
          },
          select: { id: true },
        });
        await audit(u, isIn ? "cash.deposit" : "cash.expense", "cash", txRow.id, {
          cashbox: box.name,
          amount: signedAmount,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: txRow.id });
      } else if (op.type === "blacklist_add") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для добавления в ЧС" });
          continue;
        }
        const existing = await prisma.blacklistEntry.findUnique({
          where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
          select: { id: true },
        });
        if (existing) {
          results.push({ opId: op.opId, status: "duplicate", entityId: existing.id });
          continue;
        }
        const phone = normalizePhone(op.payload.phone) || op.payload.phone;
        const entry = await prisma.blacklistEntry.create({
          data: {
            orgId: u.orgId,
            fullName: op.payload.fullName?.trim() || null,
            phone,
            reason: op.payload.reason,
            amountDue: op.payload.amountDue ?? null,
            consent: true,
            clientOpId: op.opId,
          },
          select: { id: true },
        });
        await audit(u, "blacklist.add", "blacklist", entry.id, {
          phone,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: entry.id });
      } else if (op.type === "whatsapp_reminder") {
        const res = await sendEvolutionText(u.orgId, op.payload.clientPhone, op.payload.text);
        if (!res.ok) {
          results.push({
            opId: op.opId,
            status: "error",
            error: res.error || "Не удалось отправить сообщение в WhatsApp",
          });
          continue;
        }
        await audit(u, "reminder.whatsapp_offline_sync", "organization", u.orgId, {
          phone: op.payload.clientPhone,
          contractId: op.payload.contractId ? resolveLocalId(op.payload.contractId, contractIdMap) : null,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied" });
      } else if (op.type === "telegram_backup") {
        if (u.role !== "OWNER") {
          results.push({ opId: op.opId, status: "error", error: "Бэкап в Telegram доступен только владельцу" });
          continue;
        }
        const res = await sendOrgBackupToTelegram(
          u.orgId,
          { id: u.id, name: u.name, email: u.email },
          null,
        );
        if (!res.ok) {
          results.push({
            opId: op.opId,
            status: "error",
            error: res.error || "Не удалось отправить бэкап в Telegram",
          });
          continue;
        }
        await audit(u, "backup.telegram_offline_sync", "organization", u.orgId, {
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied" });
      } else if (op.type === "debtor_contact") {
        const resolvedContractId = resolveLocalId(op.payload.contractId, contractIdMap);
        const contract = await prisma.contract.findFirst({
          where: { id: resolvedContractId, ...contractScope(u) },
          select: { id: true },
        });
        if (!contract) {
          results.push({ opId: op.opId, status: "error", error: "Договор не найден" });
          continue;
        }
        const created = await prisma.contactLog.create({
          data: {
            orgId: u.orgId,
            contractId: contract.id,
            userId: u.id,
            type: op.payload.type,
            text: op.payload.text?.trim() || null,
            promiseDate: op.payload.promiseDate ? parseDate(op.payload.promiseDate) : null,
            promiseAmount: op.payload.promiseAmount ?? null,
          },
          select: { id: true },
        });
        await audit(u, "contact.add", "contract", contract.id, {
          type: op.payload.type,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id });
      } else if (op.type === "product_create") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для добавления товара" });
          continue;
        }
        const created = await prisma.product.create({
          data: {
            orgId: u.orgId,
            name: op.payload.name,
            price: op.payload.price,
            purchasePrice: canSeeFinance(u) ? (op.payload.purchasePrice ?? 0) : 0,
            sku: op.payload.sku?.trim() || null,
            stock: op.payload.stock ?? null,
            description: op.payload.description?.trim() || null,
            inStorefront: op.payload.inStorefront ?? true,
          },
          select: { id: true },
        });
        productIdMap.set(op.payload.localId, created.id);
        await audit(u, "product.create", "product", created.id, {
          name: op.payload.name,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      } else if (op.type === "supplier_create") {
        if (u.role !== "OWNER") {
          results.push({ opId: op.opId, status: "error", error: "Добавление поставщика доступно только владельцу" });
          continue;
        }
        const created = await prisma.supplier.create({
          data: {
            orgId: u.orgId,
            name: op.payload.name,
            phone: op.payload.phone?.trim() ? normalizePhone(op.payload.phone) || op.payload.phone.trim() : null,
            notes: op.payload.notes?.trim() || null,
          },
          select: { id: true },
        });
        supplierIdMap.set(op.payload.localId, created.id);
        await audit(u, "supplier.create", "supplier", created.id, {
          name: op.payload.name,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      } else if (op.type === "application_create") {
        if (!canManageContracts(u)) {
          results.push({ opId: op.opId, status: "error", error: "Недостаточно прав для создания заявки" });
          continue;
        }
        const bp = op.payload.markupBp ?? 1500;
        const roundTo = u.org.roundTo ?? 100;
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.termMonths,
          markupBp: bp,
          base: "REMAINDER",
          roundTo,
        });
        const created = await prisma.application.create({
          data: {
            orgId: u.orgId,
            source: "MANUAL",
            status: "NEW",
            fullName: op.payload.fullName,
            phone: normalizePhone(op.payload.phone) || op.payload.phone,
            productName: op.payload.productName,
            price: op.payload.price,
            downPayment: op.payload.downPayment,
            termMonths: op.payload.termMonths,
            markupBp: bp,
            markup: calc.markup,
            monthly: calc.monthly,
            monthlyIncome: op.payload.monthlyIncome ?? null,
            address: op.payload.address?.trim() || null,
            workplace: op.payload.workplace?.trim() || null,
            note: op.payload.note?.trim() || null,
          },
          select: { id: true },
        });
        await audit(u, "application.create", "application", created.id, {
          fullName: op.payload.fullName,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      } else if (op.type === "investor_create") {
        if (u.role !== "OWNER") {
          results.push({ opId: op.opId, status: "error", error: "Добавление инвестора доступно только владельцу" });
          continue;
        }
        const created = await prisma.investor.create({
          data: {
            orgId: u.orgId,
            name: op.payload.name,
            phone: op.payload.phone?.trim() ? normalizePhone(op.payload.phone) || op.payload.phone.trim() : null,
            email: op.payload.email?.trim() || null,
            profitShareBp: op.payload.profitShareBp,
            notes: op.payload.notes?.trim() || null,
            autoReinvestProfit: op.payload.autoReinvestProfit ?? false,
            autoReinvestReturns: op.payload.autoReinvestReturns ?? true,
          },
          select: { id: true },
        });
        investorIdMap.set(op.payload.localId, created.id);
        await audit(u, "investor.create", "investor", created.id, {
          name: op.payload.name,
          offlineSync: true,
          clientOpId: op.opId,
        });
        results.push({ opId: op.opId, status: "applied", entityId: created.id, localId: op.payload.localId });
      }
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        results.push({ opId: op.opId, status: "duplicate" });
        continue;
      }
      results.push({
        opId: op.opId,
        status: "error",
        error: err instanceof Error ? err.message : "Ошибка синхронизации операции",
      });
    }
  }

  return NextResponse.json(
    { ok: true, results, syncedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
