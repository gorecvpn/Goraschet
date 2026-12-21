import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { loadPaymentReceiptForPdf } from "@/lib/receiptData";
import { generatePaymentReceiptPdf, receiptPdfFileName } from "@/lib/receiptPdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });

  const data = await loadPaymentReceiptForPdf(user, id);
  if (!data) return NextResponse.json({ error: "Оплата не найдена" }, { status: 404 });

  const pdfBytes = await generatePaymentReceiptPdf(data);
  const fileName = receiptPdfFileName(data.paymentId);
  const download = new URL(req.url).searchParams.get("download") === "1";

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": (download ? "attachment" : "inline") + '; filename="' + fileName + '"',
      "Cache-Control": "no-store",
    },
  });
}
