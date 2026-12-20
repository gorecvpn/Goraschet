import { NextResponse } from "next/server";
import { z } from "zod";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { canTakePayments } from "@/lib/access";
import { addPayment } from "@/lib/payments";
import { parseDate } from "@/lib/dates";
import type { OfflineSyncResultItem } from "@/lib/offlineSyncPure";

export const dynamic = "force-dynamic";

const PaymentOpSchema = z.object({
  opId: z.string().trim().min(1).max(128),
  type: z.literal("payment"),
  createdAt: z.string().min(1).max(64),
  payload: z.object({
    contractId: z.string().trim().min(1).max(128),
    cashboxId: z.string().trim().min(1).max(128),
    amount: z.number().int().positive(),
    paidAt: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    comment: z.string().max(500).optional(),
  }),
});

const SyncBodySchema = z.object({
  operations: z.array(PaymentOpSchema).max(100),
});

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Необходима авторизация" }, { status: 401, headers: { "Cache-Control": "no-store" } });
  }
  if (!canTakePayments(u)) {
    return NextResponse.json({ error: "Недостаточно прав для приёма оплат" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400, headers: { "Cache-Control": "no-store" } });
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

  for (const op of ops) {
    try {
      const existing = await prisma.payment.findUnique({
        where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
        select: { id: true },
      });
      if (existing) {
        results.push({ opId: op.opId, status: "duplicate", paymentId: existing.id });
        continue;
      }

      const paidDate = parseDate(op.payload.paidAt);
      const payment = await addPayment(u, {
        contractId: op.payload.contractId,
        cashboxId: op.payload.cashboxId,
        amount: op.payload.amount,
        date: paidDate,
        note: op.payload.comment?.trim() || null,
        clientOpId: op.opId,
        offlineSync: { clientCreatedAt: op.createdAt },
      });
      results.push({ opId: op.opId, status: "applied", paymentId: payment.id });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
        const existing = await prisma.payment
          .findUnique({
            where: { orgId_clientOpId: { orgId: u.orgId, clientOpId: op.opId } },
            select: { id: true },
          })
          .catch(() => null);
        results.push({ opId: op.opId, status: "duplicate", ...(existing ? { paymentId: existing.id } : {}) });
        continue;
      }
      results.push({
        opId: op.opId,
        status: "error",
        error: err instanceof Error ? err.message : "Ошибка проведения оплаты",
      });
    }
  }

  return NextResponse.json(
    { ok: true, results, syncedAt: new Date().toISOString() },
    { headers: { "Cache-Control": "no-store" } },
  );
}
