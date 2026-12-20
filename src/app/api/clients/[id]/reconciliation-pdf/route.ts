import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { clientScope } from "@/lib/access";
import { prisma } from "@/lib/db";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { contractState } from "@/lib/stats";
import { todayDate } from "@/lib/dates";
import { generateClientReconciliationPdf } from "@/lib/reportPdfs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });

  const client = await prisma.client.findFirst({
    where: { id, ...clientScope(user) },
    include: {
      org: { select: { name: true, contractPrefix: true, signerName: true } },
      contracts: {
        orderBy: { number: "desc" },
        include: {
          schedule: { orderBy: { index: "asc" } },
          payments: { orderBy: { date: "asc" } },
        },
      },
    },
  });

  if (!client) {
    return NextResponse.json({ error: "Клиент не найден" }, { status: 404 });
  }

  const today = todayDate();
  let totalCharged = 0;
  let totalPaid = 0;
  let totalRemaining = 0;

  const contractRows = client.contracts.map((c) => {
    const st = contractState(c, today);
    const num = client.org.contractPrefix + c.number;
    if (c.status !== "CANCELLED") {
      totalCharged += c.total;
      totalPaid += st.collected;
      totalRemaining += st.remaining;
    }
    return {
      contractNumber: num,
      startDate: c.startDate,
      productName: c.productName,
      total: c.total,
      paid: st.collected,
      remaining: st.remaining,
      statusLabel: CONTRACT_STATUS_LABEL[c.status],
    };
  });

  const paymentRows = client.contracts
    .flatMap((c) =>
      c.payments.map((p) => ({
        date: p.date,
        contractNumber: client.org.contractPrefix + c.number,
        kindLabel: PAYMENT_KIND_LABEL[p.kind],
        amount: p.amount,
        note: p.note,
      }))
    )
    .sort((a, b) => a.date.getTime() - b.date.getTime());

  const pdfBytes = await generateClientReconciliationPdf({
    orgName: client.org.name,
    orgSigner: client.org.signerName,
    clientFullName: client.fullName,
    clientPhone: client.phone,
    clientPassport: client.passport,
    generatedAt: today,
    totalCharged,
    totalPaid,
    totalRemaining,
    contracts: contractRows,
    payments: paymentRows,
  });

  const safeId = client.id.replace(/[^a-zA-Z0-9_-]/g, "");
  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="akt-sverki-${safeId}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
