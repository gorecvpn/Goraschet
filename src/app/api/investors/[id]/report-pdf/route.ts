import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { canSeeFinance } from "@/lib/access";
import { prisma } from "@/lib/db";
import { loadInvestorBooks } from "@/lib/funding";
import { summarizeInvestor, investorParts, positionOf } from "@/lib/investors";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";
import { todayDate, toISODate } from "@/lib/dates";
import { generateInvestorMonthlyReportPdf } from "@/lib/reportPdfs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const RU_MONTHS = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function resolvePeriod(monthParam: string | null) {
  const today = todayDate();
  const defaultYm = toISODate(today).slice(0, 7);
  const ym = monthParam && /^\d{4}-(0[1-9]|1[0-2])$/.test(monthParam) ? monthParam : defaultYm;
  const [yStr, mStr] = ym.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const start = new Date(Date.UTC(y, m - 1, 1));
  const endExclusive = new Date(Date.UTC(y, m, 1));
  const label = `${RU_MONTHS[m - 1]} ${y}`;
  return { ym, start, endExclusive, label, today };
}

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Требуется авторизация" }, { status: 401 });
  if (!canSeeFinance(user)) {
    return NextResponse.json({ error: "Недостаточно прав" }, { status: 403 });
  }

  const inv = await prisma.investor.findFirst({
    where: { id, orgId: user.orgId },
    include: { org: { select: { name: true, contractPrefix: true, signerName: true } } },
  });
  if (!inv) {
    return NextResponse.json({ error: "Инвестор не найден" }, { status: 404 });
  }

  const url = new URL(req.url);
  const period = resolvePeriod(url.searchParams.get("month"));

  const [books, txs] = await Promise.all([
    loadInvestorBooks(user.orgId),
    prisma.cashTransaction.findMany({
      where: { orgId: user.orgId, investorId: inv.id },
      include: { cashbox: { select: { name: true } } },
      orderBy: { date: "asc" },
    }),
  ]);

  const summary = summarizeInvestor(inv, books.contracts, books.txs);
  const byId = new Map(books.contracts.map((c) => [c.id, c]));

  // Вычисляем заработанную долю наценки именно за выбранный месяц
  // как разницу между накопленной прибылью на конец месяца и на начало месяца.
  const contractsBefore = books.contracts.map((c) => ({
    ...c,
    payments: c.payments.filter((p) => p.date < period.start),
  }));
  const contractsUpToEnd = books.contracts.map((c) => ({
    ...c,
    payments: c.payments.filter((p) => p.date < period.endExclusive),
  }));
  const legacyShare = (investorId: string) =>
    investorId === inv.id ? inv.profitShareBp : undefined;
  const profitOf = (list: typeof books.contracts) => {
    let total = 0;
    for (const c of list) {
      for (const part of investorParts(c, legacyShare)) {
        if (part.investorId === inv.id) total += positionOf(c, part).profit;
      }
    }
    return total;
  };
  const accruedProfitPeriod = Math.max(0, profitOf(contractsUpToEnd) - profitOf(contractsBefore));

  const periodTxs = txs.filter(
    (t) => t.date >= period.start && t.date < period.endExclusive
  );
  const paidOutPeriod = periodTxs
    .filter((t) => t.type === "INVESTOR_OUT")
    .reduce((s, t) => s + Math.abs(t.amount), 0);

  const contractRows = summary.positions
    .map((p) => {
      const c = byId.get(p.contractId);
      if (!c) return null;
      return {
        contractNumber: inv.org.contractPrefix + c.number,
        clientName: c.client.fullName,
        productName: c.productName,
        capital: p.capital,
        returned: p.returned,
        inDeal: p.inDeal,
        profit: p.profit,
        statusLabel: CONTRACT_STATUS_LABEL[c.status],
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const pdfBytes = await generateInvestorMonthlyReportPdf({
    orgName: inv.org.name,
    orgSigner: inv.org.signerName,
    investorName: inv.name,
    investorPhone: inv.phone,
    profitShareBp: inv.profitShareBp,
    periodLabel: period.label,
    generatedAt: period.today,
    investedTotal: summary.invested,
    returnedCapital: summary.returned,
    inDeals: summary.inDeals,
    accruedProfitTotal: summary.accrued,
    accruedProfitPeriod,
    paidOutTotal: summary.paidOut,
    paidOutPeriod,
    payable: summary.payable,
    contracts: contractRows,
    periodTxs: periodTxs.map((t) => ({
      date: t.date,
      typeLabel:
        t.type === "INVESTOR_IN"
          ? "Вклад"
          : t.type === "INVESTOR_OUT"
          ? "Выплата"
          : "Операция",
      cashboxName: t.cashbox.name,
      amount: Math.abs(t.amount),
      note: t.note,
    })),
  });

  const safeId = inv.id.replace(/[^a-zA-Z0-9_-]/g, "");
  return new NextResponse(Buffer.from(pdfBytes), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="otchet-investora-${safeId}-${period.ym}.pdf"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
