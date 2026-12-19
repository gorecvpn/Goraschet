import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "./db";
import { isMasterOwnerAccount, resolveEffectiveOrgContext } from "./masterOrg";

const COOKIE = "rs_session";
const SESSION_DAYS = 30;

export async function hashPassword(pw: string) {
  return bcrypt.hash(pw, 10);
}
export async function verifyPassword(pw: string, hash: string) {
  return bcrypt.compare(pw, hash);
}

function sha(s: string) {
  return createHash("sha256").update(s).digest("hex");
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 86400000);
  await prisma.session.create({ data: { userId, tokenHash: sha(token), expiresAt } });
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.APP_URL?.startsWith("https://") ?? false,
    path: "/",
    expires: expiresAt,
  });
}

/** sha256 токена текущей сессии (из cookie) или null. */
export async function currentSessionTokenHash(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  return token ? sha(token) : null;
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha(token) } });
  jar.delete(COOKIE);
}

export const getCurrentUser = cache(async () => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const s = await prisma.session.findUnique({
    where: { tokenHash: sha(token) },
    include: { user: { include: { org: true } } },
  });
  if (!s || s.expiresAt < new Date() || !s.user.active) return null;

  const homeOrg = s.user.org;
  const isMasterOwner = isMasterOwnerAccount({ role: s.user.role, org: homeOrg });

  const actingOrg =
    isMasterOwner && s.actingOrgId && s.actingOrgId !== homeOrg.id
      ? await prisma.organization.findUnique({ where: { id: s.actingOrgId } })
      : null;

  const { effectiveOrg, isActingInOtherOrg, shouldClearActingOrg } = resolveEffectiveOrgContext({
    isMasterOwner,
    homeOrg,
    actingOrgId: s.actingOrgId,
    actingOrg,
  });

  if (shouldClearActingOrg) {
    await prisma.session.update({ where: { id: s.id }, data: { actingOrgId: null } }).catch(() => {});
  }

  return {
    ...s.user,
    org: effectiveOrg,
    orgId: effectiveOrg.id,
    role: isActingInOtherOrg ? ("OWNER" as Role) : s.user.role,
    seeAllClients: isActingInOtherOrg ? true : s.user.seeAllClients,
    canDelete: isActingInOtherOrg ? true : s.user.canDelete,
    isMasterOwner,
    homeOrgId: homeOrg.id,
    homeOrgName: homeOrg.name,
    isActingInOtherOrg,
    sessionId: s.id,
  };
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (roles && !roles.includes(u.role)) redirect("/dashboard?err=" + encodeURIComponent("Недостаточно прав"));
  return u;
}

// Простая защита от перебора паролей (в памяти процесса)
const attempts = new Map<string, { n: number; until: number }>();
export function loginThrottle(key: string): boolean {
  const a = attempts.get(key);
  return !!a && a.n >= 10 && a.until > Date.now();
}
export function loginFailed(key: string) {
  const a = attempts.get(key);
  const now = Date.now();
  if (!a || a.until < now) attempts.set(key, { n: 1, until: now + 15 * 60000 });
  else a.n++;
}
export function loginOk(key: string) {
  attempts.delete(key);
}
