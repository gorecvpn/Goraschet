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
    price: z.number().int().positive(),
    purchasePrice: z.number().int().min(0).optional(),
    downPayment: z.number().int().min(0),
    markupBp: z.number().int().min(0).max(50000),
    months: z.number().int().min(1).max(120),
    markupBase: z.enum(["REMAINDER", "PRICE"]).default("REMAINDER"),
    startDate: ISO_DATE,
    firstDueDate: ISO_DATE.optional(),
    cashboxId: z.string().trim().max(128).optional(),
    note: z.string().max(1000).optional(),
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
    note: z.string().max(500).optional(),
  }),
});

const BlacklistAddOpSchema = z.object({
  ...BaseOp,
  type: z.literal("blacklist_add"),
  payload: z.object({
    fullName: z.string().trim().max(200).optional(),
    phone: z.string().trim().min(5).max(40),
    reason: z.string().trim().min(2).max(500),
  }),
});

const WhatsappReminderOpSchema = z.object({
  ...BaseOp,
  type: z.literal("whatsapp_reminder"),
  payload: z.object({
    contractId: z.string().trim().max(128).optional(),
    clientPhone: z.string().trim().min(5).max(40),
    clientName: z.string().trim().max(200).optional(),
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

const AnyOpSchema = z.discriminatedUnion("type", [
  PaymentOpSchema,
  ClientCreateOpSchema,
  ClientUpdateOpSchema,
  ContractCreateOpSchema,
  CashboxTxOpSchema,
  BlacklistAddOpSchema,
  WhatsappReminderOpSchema,
  TelegramBackupOpSchema,
]);

const SyncBodySchema = z.object({
  operations: z.array(AnyOpSchema).max(100),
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
    return NextResponse.json(
      { error: "Некорректный JSON" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const parsed = SyncBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Некорректный формат очереди синхронизации" },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }

  const ops = [...parsed.data.operations].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const results: OfflineSyncResultItem[] = [];
  const clientIdMap = new Map<string, string>();
  const contractIdMap = new Map<string, string>();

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
        const created = await prisma.client.create({
          data: {
            orgId: u.orgId,
            fullName: op.payload.fullName,
            phone: normalizePhone(op.payload.phone) || op.payload.phone,
            notes: op.payload.note?.trim() || null,
            address: op.payload.address?.trim() || null,
            managerId: u.role === "MANAGER" ? u.id : null,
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

        const roundTo = u.org.roundTo ?? 100;
        const calc = calcContract({
          price: op.payload.price,
          downPayment: op.payload.downPayment,
          termMonths: op.payload.months,
          markupBp: op.payload.markupBp,
          base: op.payload.markupBase,
          roundTo,
        });
        const startDate = parseDate(op.payload.startDate);
        const firstDueIso = op.payload.firstDueDate || addOneMonthIso(op.payload.startDate);
        const firstDueDate = parseDate(firstDueIso);
        const schedule = generateSchedule(calc.financed, op.payload.months, firstDueDate, roundTo);
        const purchasePrice = canSeeFinance(u) ? (op.payload.purchasePrice ?? 0) : 0;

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
              managerId: u.role === "MANAGER" ? u.id : null,
              markupPeriod: "TERM",
              markupBase: op.payload.markupBase,
              productName: op.payload.productName,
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
              schedule: {
                create: schedule.map((s) => ({
                  index: s.index,
                  dueDate: s.dueDate,
                  amount: s.amount,
                })),
              },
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
