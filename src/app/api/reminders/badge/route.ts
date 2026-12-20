import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/db";
import { contractScope } from "@/lib/access";
import { todayDate } from "@/lib/dates";

export const dynamic = "force-dynamic";

export async function GET() {
  const u = await getCurrentUser();
  if (!u) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const today = todayDate();
  const dueItems = await prisma.scheduleItem.findMany({
    where: {
      dueDate: { lte: today },
      paidAt: null,
      contract: {
        ...contractScope(u),
        status: "ACTIVE",
      },
    },
    select: { amount: true, paidAmount: true },
    take: 500,
  });

  let count = 0;
  for (const item of dueItems) {
    if (item.paidAmount < item.amount) count++;
  }

  return NextResponse.json(
    { count },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    },
  );
}
