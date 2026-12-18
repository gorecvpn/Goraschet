import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { createHash, randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import type { Role } from "@prisma/client";
import { prisma } from "./db";
import { IMPERSONATION_COOKIE, verifyImpersonationToken } from "./impersonation";
import { hasAdminPermission } from "./adminRbac";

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

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await prisma.session.deleteMany({ where: { tokenHash: sha(token) } });
  jar.delete(COOKIE);
}

export const getCurrentUser = cache(async () => {
  const jar = await cookies();

  // Режим поддержки («войти как компания»): проверяем подписанную cookie и активного админа с правом impersonate
  const impRaw = jar.get(IMPERSONATION_COOKIE)?.value;
  if (impRaw) {
    const payload = verifyImpersonationToken(impRaw, "session");
    if (payload) {
      const admin = await prisma.platformAdmin.findUnique({
        where: { id: payload.adminId },
        select: { id: true, email: true, role: true, active: true },
      });
      if (admin && admin.active && hasAdminPermission(admin.role, "impersonate")) {
        const users = await prisma.user.findMany({
          where: { orgId: payload.orgId, active: true },
          include: { org: true },
          orderBy: { createdAt: "asc" },
        });
        const target = users.find((x) => x.role === "OWNER") ?? users[0];
        if (target) {
          return {
            ...target,
            impersonatedBy: { adminId: admin.id, adminEmail: admin.email },
          };
        }
      }
    }
  }

  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const s = await prisma.session.findUnique({ where: { tokenHash: sha(token) }, include: { user: { include: { org: true } } } });
  if (!s || s.expiresAt < new Date() || !s.user.active) return null;
  return {
    ...s.user,
    impersonatedBy: null as { adminId: string; adminEmail: string } | null,
  };
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function requireUser(roles?: Role[]): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/login");
  if (roles && !roles.includes(u.role)) redirect("/dashboard?err=" + encodeURIComponent("Недостаточно прав"));
  return u;
}

export async function requireSuperAdmin(): Promise<CurrentUser> {
  const u = await getCurrentUser();
  if (!u) redirect("/admin/login");
  if (!isSuperAdmin(u)) redirect("/admin/login?error=forbidden");
  return u;
}

/** Супер-админ по списку SUPERADMIN_EMAILS в окружении. */
export function isEnvSuperAdmin(email: string) {
  const list = (process.env.SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return list.includes(email.toLowerCase());
}

export function isSuperAdmin(u: { isSuperAdmin: boolean; email: string }) {
  const list = (process.env.SUPERADMIN_EMAILS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  return u.isSuperAdmin || list.includes(u.email.toLowerCase());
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
