import { notFound } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { overdueInfo } from "@/lib/money";
import { formatDate, formatDateTime, todayDate } from "@/lib/dates";
import { PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { PaymentReceiptView } from "@/components/views/PaymentReceiptView";

export const metadata = { title: "Квитанция" };

export default async function Receipt({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const u = await requireUser();
  const p = await prisma.payment.findFirst({
    where: { id, orgId: u.orgId, contract: contractScope(u) },
    include: { contract: { include: { client: true, schedule: true } }, cashbox: true, user: true },
  });
  if (!p) notFound();
  const c = p.contract;
  const left = c.status === "ACTIVE" ? overdueInfo(c.schedule, todayDate()).remaining : 0;

  return (
    <PaymentReceiptView
      data={{
        id: p.id,
        receiptNumber: p.id.slice(-8).toUpperCase(),
        orgName: u.org.name,
        amount: p.amount,
        contractId: c.id,
        contractNumberLabel: u.org.contractPrefix + c.number,
        contractStartDateLabel: formatDate(c.startDate),
        clientName: c.client.fullName,
        clientPhone: c.client.phone,
        productName: c.productName,
        paymentKindLabel: PAYMENT_KIND_LABEL[p.kind],
        paymentDateLabel: formatDate(p.date),
        cashboxName: p.cashbox?.name ?? "—",
        receiverName: p.user?.name ?? "—",
        remainingAmount: left,
        generatedAtLabel: formatDateTime(new Date()),
      }}
    />
  );
}
