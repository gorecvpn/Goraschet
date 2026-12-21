import { prisma } from "./db";
import { contractScope } from "./access";
import { overdueInfo } from "./money";
import { formatDate, todayDate } from "./dates";
import { PAYMENT_KIND_LABEL } from "./contracts";
import { receiptShortId, type PaymentReceiptPdfData } from "./receiptPdf";

type ScopeUser = Parameters<typeof contractScope>[0];

/** Загружает оплату для PDF-квитанции с проверкой организации и прав сотрудника. */
export async function loadPaymentReceiptForPdf(
  user: ScopeUser,
  id: string
): Promise<(PaymentReceiptPdfData & { clientPhone: string; paymentId: string }) | null> {
  const p = await prisma.payment.findFirst({
    where: { id, orgId: user.orgId, contract: contractScope(user) },
    include: { contract: { include: { client: true, schedule: true } }, cashbox: true, user: true, org: true },
  });
  if (!p) return null;
  const c = p.contract;
  const left = c.status === "ACTIVE" ? overdueInfo(c.schedule, todayDate()).remaining : 0;
  return {
    paymentId: p.id,
    receiptNumber: receiptShortId(p.id),
    orgName: p.org.name,
    orgPhone: p.org.phone,
    amount: p.amount,
    contractNumberLabel: p.org.contractPrefix + c.number,
    contractStartDateLabel: formatDate(c.startDate),
    clientName: c.client.fullName,
    clientPhone: c.client.phone ?? "",
    productName: c.productName,
    paymentKindLabel: PAYMENT_KIND_LABEL[p.kind],
    paymentDate: p.date,
    createdAt: p.createdAt,
    cashboxName: p.cashbox?.name ?? "—",
    receiverName: p.user?.name ?? "—",
    remainingAmount: left,
    note: p.note,
  };
}
