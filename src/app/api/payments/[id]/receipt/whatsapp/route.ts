import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { loadPaymentReceiptForPdf } from "@/lib/receiptData";
import { fmtReceiptRub, generatePaymentReceiptPdf, receiptPdfFileName } from "@/lib/receiptPdf";
import {
  getEvolutionInstanceStatus,
  isEvolutionConfigured,
  normalizeEvolutionPhone,
  sendEvolutionDocument,
} from "@/lib/evolutionApi";
import { formatPhone } from "@/lib/normalize";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const NOT_CONNECTED_MSG =
  "WhatsApp компании не подключён. Подключите его в Настройках или отправьте PDF вручную.";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });

  const data = await loadPaymentReceiptForPdf(user, id);
  if (!data) return NextResponse.json({ error: "Оплата не найдена" }, { status: 404 });

  if (!normalizeEvolutionPhone(data.clientPhone)) {
    return NextResponse.json(
      { error: "У клиента не указан номер телефона — PDF-квитанцию отправить нельзя.", code: "CLIENT_NO_PHONE" },
      { status: 400 }
    );
  }

  if (!isEvolutionConfigured()) {
    return NextResponse.json({ error: NOT_CONNECTED_MSG, code: "WHATSAPP_NOT_CONNECTED" }, { status: 422 });
  }
  const status = await getEvolutionInstanceStatus(user.orgId);
  if (!status.connected) {
    return NextResponse.json({ error: NOT_CONNECTED_MSG, code: "WHATSAPP_NOT_CONNECTED" }, { status: 422 });
  }

  const pdfBytes = await generatePaymentReceiptPdf(data);
  const fileName = receiptPdfFileName(data.paymentId);
  const caption =
    "Квитанция об оплате " +
    fmtReceiptRub(data.amount) +
    " по договору " +
    data.contractNumberLabel +
    ". " +
    data.orgName +
    ". Без процентов и штрафов.";

  const res = await sendEvolutionDocument(user.orgId, data.clientPhone, {
    buffer: pdfBytes,
    fileName,
    mimetype: "application/pdf",
    caption,
  });

  if (!res.ok) {
    if (res.notConnected) {
      return NextResponse.json({ error: NOT_CONNECTED_MSG, code: "WHATSAPP_NOT_CONNECTED" }, { status: 422 });
    }
    return NextResponse.json(
      { error: res.error ?? "Не удалось отправить PDF-квитанцию в WhatsApp", code: "WHATSAPP_SEND_FAILED" },
      { status: 502 }
    );
  }

  return NextResponse.json({ ok: true, phone: formatPhone(data.clientPhone), fileName });
}
