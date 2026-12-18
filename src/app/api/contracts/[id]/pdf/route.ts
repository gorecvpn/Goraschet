import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { getCurrentPlatformAdmin } from "@/lib/adminAuth";
import { contractScope } from "@/lib/access";
import { generateMurabahaContractPdf, type MurabahaPdfGuarantor, type MurabahaPdfItem } from "@/lib/contractPdf";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;

  // Разрешаем: участнику компании (включая режим поддержки «войти как компания») ИЛИ авторизованному PlatformAdmin
  const user = await getCurrentUser();
  let contract = null;

  if (user) {
    contract = await prisma.contract.findFirst({
      where: { id, ...contractScope(user) },
      include: {
        org: true,
        client: true,
        schedule: { orderBy: { index: "asc" } },
      },
    });
  }

  if (!contract) {
    const admin = await getCurrentPlatformAdmin();
    if (admin) {
      contract = await prisma.contract.findUnique({
        where: { id },
        include: {
          org: true,
          client: true,
          schedule: { orderBy: { index: "asc" } },
        },
      });
    } else if (!user) {
      return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
    }
  }

  if (!contract) {
    return NextResponse.json({ error: "Договор не найден" }, { status: 404 });
  }

  const contractNumber = contract.org.contractPrefix + contract.number;
  const guarantors = Array.isArray(contract.guarantors) ? (contract.guarantors as unknown as MurabahaPdfGuarantor[]) : [];
  const items = Array.isArray(contract.items) ? (contract.items as unknown as MurabahaPdfItem[]) : [];

  const pdfBytes = await generateMurabahaContractPdf({
    contractNumber,
    startDate: contract.startDate,
    firstDueDate: contract.firstDueDate,
    productName: contract.productName,
    productDetails: contract.productDetails,
    items,
    price: contract.price,
    markup: contract.markup,
    total: contract.total,
    downPayment: contract.downPayment,
    termMonths: contract.termMonths,
    intervalDays: contract.intervalDays,
    org: contract.org,
    client: contract.client,
    guarantors,
    schedule: contract.schedule,
  });

  const url = new URL(req.url);
  const inline = url.searchParams.get("inline") === "1";
  const safeId = contract.id.replace(/[^a-zA-Z0-9_-]/g, "");
  const disposition = inline
    ? 'inline; filename="dogovor-murabaha-' + safeId + '.pdf"'
    : 'attachment; filename="dogovor-murabaha-' + safeId + '.pdf"';

  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": disposition,
      "Cache-Control": "no-store",
    },
  });
}
