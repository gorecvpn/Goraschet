import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { hasAdminPermission } from "@/lib/adminRbac";
import { publicOrigin } from "@/lib/url";
import {
  IMPERSONATION_COOKIE,
  IMPERSONATION_TTL_MS,
  signImpersonationToken,
  verifyImpersonationToken,
} from "@/lib/impersonation";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const token = url.searchParams.get("token");
  const payload = verifyImpersonationToken(token, "handoff");
  if (!payload) {
    return NextResponse.json({ error: "Ссылка входа устарела или недействительна" }, { status: 403 });
  }

  const [admin, org] = await Promise.all([
    prisma.platformAdmin.findUnique({
      where: { id: payload.adminId },
      select: { id: true, email: true, role: true, active: true },
    }),
    prisma.organization.findUnique({
      where: { id: payload.orgId },
      select: { id: true, name: true },
    }),
  ]);

  if (!admin || !admin.active || !hasAdminPermission(admin.role, "impersonate")) {
    return NextResponse.json({ error: "Недостаточно прав для входа в режим поддержки" }, { status: 403 });
  }
  if (!org) {
    return NextResponse.json({ error: "Компания не найдена" }, { status: 404 });
  }

  const sessionToken = signImpersonationToken(
    {
      kind: "session",
      orgId: org.id,
      orgName: org.name,
      adminId: admin.id,
      adminEmail: admin.email,
    },
    IMPERSONATION_TTL_MS,
  );

  await audit(
    { orgId: org.id, id: null },
    "admin.impersonate.start",
    "organization",
    org.id,
    {
      orgName: org.name,
      adminId: admin.id,
      adminEmail: admin.email,
      by: admin.email,
    },
  );

  const origin = publicOrigin(req);
  const res = NextResponse.redirect(new URL("/dashboard", origin), { status: 303 });
  res.cookies.set(IMPERSONATION_COOKIE, sessionToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://") || process.env.NODE_ENV === "production",
    path: "/",
    expires: new Date(Date.now() + IMPERSONATION_TTL_MS),
  });
  return res;
}
