import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";
import { publicOrigin } from "@/lib/url";
import {
  IMPERSONATION_COOKIE,
  buildAdminCompanyReturnUrl,
  verifyImpersonationToken,
} from "@/lib/impersonation";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const jar = await cookies();
  const raw = jar.get(IMPERSONATION_COOKIE)?.value;
  const payload = verifyImpersonationToken(raw, "session");

  const origin = publicOrigin(req);
  let dest = new URL("/dashboard", origin).toString();
  if (payload) {
    const orgExists = await prisma.organization.findUnique({
      where: { id: payload.orgId },
      select: { id: true, name: true },
    });
    if (orgExists) {
      await audit(
        { orgId: orgExists.id, id: null },
        "admin.impersonate.stop",
        "organization",
        orgExists.id,
        {
          orgName: orgExists.name,
          adminId: payload.adminId,
          adminEmail: payload.adminEmail,
          by: payload.adminEmail,
        },
      );
    }
    const returnUrl = buildAdminCompanyReturnUrl(payload.orgId);
    dest = returnUrl.startsWith("http") ? returnUrl : new URL(returnUrl, origin).toString();
  }

  const res = NextResponse.redirect(dest, { status: 303 });
  res.cookies.delete(IMPERSONATION_COOKIE);
  return res;
}
