import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { resolveSwitchTarget } from "@/lib/masterOrg";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  if (!u.isMasterOwner) return NextResponse.json({ error: "Forbidden" }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { orgId?: unknown } | null;
  if (!body || typeof body !== "object") {
    return NextResponse.json({ error: "Неверный запрос" }, { status: 400 });
  }

  const requestedOrgId =
    body.orgId === null || body.orgId === undefined
      ? null
      : typeof body.orgId === "string"
        ? body.orgId.trim()
        : null;

  const target =
    requestedOrgId && requestedOrgId !== u.homeOrgId
      ? await prisma.organization.findUnique({ where: { id: requestedOrgId }, select: { id: true, name: true } })
      : null;

  const decision = resolveSwitchTarget({
    isMasterOwner: u.isMasterOwner,
    homeOrgId: u.homeOrgId,
    requestedOrgId,
    targetExists: Boolean(target),
  });

  if (!decision.ok) {
    return NextResponse.json({ error: decision.error }, { status: decision.status });
  }

  await prisma.session.update({
    where: { id: u.sessionId },
    data: { actingOrgId: decision.nextActingOrgId },
  });

  return NextResponse.json({
    ok: true,
    activeOrgId: decision.nextActingOrgId ?? u.homeOrgId,
    activeOrgName: target ? target.name : u.homeOrgName,
    isActingInOtherOrg: decision.isActingInOtherOrg,
  });
}
