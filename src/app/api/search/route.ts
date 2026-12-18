import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { clientScope, contractScope } from "@/lib/access";
import { formatPhone } from "@/lib/normalize";
import { CONTRACT_STATUS_LABEL } from "@/lib/contracts";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const q = (searchParams.get("q") ?? "").trim();
  if (!q) {
    return NextResponse.json({ clients: [], contracts: [], investors: [] });
  }

  const digits = q.replace(/\D/g, "");
  const numQuery = /^\d+$/.test(q) ? parseInt(q, 10) : null;
  const prefixTrimmed = u.org.contractPrefix && q.toUpperCase().startsWith(u.org.contractPrefix.toUpperCase())
    ? q.slice(u.org.contractPrefix.length)
    : null;
  const prefixedNum = prefixTrimmed && /^\d+$/.test(prefixTrimmed) ? parseInt(prefixTrimmed, 10) : null;
  const contractNumber = numQuery ?? prefixedNum;

  const [clients, contracts, investors] = await Promise.all([
    prisma.client.findMany({
      where: {
        ...clientScope(u),
        OR: [
          { fullName: { contains: q, mode: "insensitive" } },
          { passport: { contains: q, mode: "insensitive" } },
          ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : [{ phone: { contains: q } }]),
        ],
      },
      select: { id: true, fullName: true, phone: true },
      orderBy: { createdAt: "desc" },
      take: 8,
    }),
    prisma.contract.findMany({
      where: {
        ...contractScope(u),
        OR: [
          { productName: { contains: q, mode: "insensitive" } },
          { client: { fullName: { contains: q, mode: "insensitive" } } },
          ...(contractNumber != null ? [{ number: contractNumber }] : []),
        ],
      },
      select: { id: true, number: true, productName: true, status: true, client: { select: { fullName: true } } },
      orderBy: { number: "desc" },
      take: 8,
    }),
    u.role === "OWNER"
      ? prisma.investor.findMany({
          where: {
            orgId: u.orgId,
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              ...(digits.length >= 3 ? [{ phone: { contains: digits } }] : []),
            ],
          },
          select: { id: true, name: true, phone: true },
          take: 5,
        })
      : Promise.resolve([]),
  ]);

  return NextResponse.json({
    clients: clients.map((c) => ({
      id: c.id,
      title: c.fullName,
      subtitle: formatPhone(c.phone),
      href: "/clients/" + c.id,
      kind: "client",
    })),
    contracts: contracts.map((c) => ({
      id: c.id,
      title: u.org.contractPrefix + c.number + " · " + c.client.fullName,
      subtitle: c.productName + " · " + CONTRACT_STATUS_LABEL[c.status],
      href: "/contracts/" + c.id,
      kind: "contract",
    })),
    investors: investors.map((i) => ({
      id: i.id,
      title: i.name,
      subtitle: i.phone ? formatPhone(i.phone) : "Инвестор",
      href: "/investors/" + i.id,
      kind: "investor",
    })),
  });
}
