import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createHash, randomBytes } from "crypto";
import type { PlatformAdmin } from "@prisma/client";
import { prisma } from "./db";
import { hashPassword, verifyPassword } from "./auth";
import { assertAdminPermission, type AdminPermission } from "./adminRbac";

export { hashPassword, verifyPassword };

export const ADMIN_SESSION_COOKIE = "goraschet_admin_session";
export const ADMIN_SESSION_TTL_MS = 7 * 86400_000;
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

function sha(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function getAllowedInitialAdminEmails(): string[] {
  return (process.env.SUPERADMIN_EMAILS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isEmailAllowedForInitialSetup(email: string): boolean {
  const allowed = getAllowedInitialAdminEmails();
  if (allowed.length === 0) return true;
  return allowed.includes(email.trim().toLowerCase());
}

export async function isInitialAdminSetupOpen(): Promise<boolean> {
  return (await prisma.platformAdmin.count()) === 0;
}

export function getLockoutRemainingMinutes(lockedUntil: Date | null): number {
  if (!lockedUntil) return 0;
  const diff = lockedUntil.getTime() - Date.now();
  if (diff <= 0) return 0;
  return Math.max(1, Math.ceil(diff / 60_000));
}

export async function recordAdminFailure(adminId: string): Promise<{ failedAttempts: number; lockedUntil: Date | null }> {
  const current = await prisma.platformAdmin.findUnique({
    where: { id: adminId },
    select: { failedAttempts: true },
  });
  const nextAttempts = (current?.failedAttempts ?? 0) + 1;
  const lockedUntil =
    nextAttempts >= MAX_FAILED_ATTEMPTS ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000) : null;
  await prisma.platformAdmin.update({
    where: { id: adminId },
    data: {
      failedAttempts: nextAttempts,
      ...(lockedUntil ? { lockedUntil } : {}),
    },
  });
  return { failedAttempts: nextAttempts, lockedUntil };
}

export async function resetAdminLockoutAndLogin(adminId: string): Promise<void> {
  await prisma.platformAdmin.update({
    where: { id: adminId },
    data: {
      failedAttempts: 0,
      lockedUntil: null,
      lastLoginAt: new Date(),
    },
  });
}

export async function createAdminSession(
  adminId: string,
  meta?: { ip?: string | null; userAgent?: string | null },
): Promise<void> {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_TTL_MS);
  await prisma.adminSession.create({
    data: {
      tokenHash: sha(token),
      adminId,
      ip: meta?.ip?.slice(0, 128) ?? null,
      userAgent: meta?.userAgent?.slice(0, 300) ?? null,
      expiresAt,
    },
  });
  (await cookies()).set(ADMIN_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export const getCurrentAdminSession = cache(async (): Promise<{ sessionId: string; admin: PlatformAdmin } | null> => {
  const token = (await cookies()).get(ADMIN_SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.adminSession.findUnique({
    where: { tokenHash: sha(token) },
    include: { admin: true },
  });
  if (!session || session.expiresAt < new Date() || !session.admin.active) return null;
  return { sessionId: session.id, admin: session.admin };
});

export async function getCurrentPlatformAdmin(): Promise<PlatformAdmin | null> {
  const s = await getCurrentAdminSession();
  return s?.admin ?? null;
}

export async function requirePlatformAdmin(): Promise<PlatformAdmin> {
  const admin = await getCurrentPlatformAdmin();
  if (!admin) redirect("/admin/login");
  return admin;
}

export async function requireAdminPermission(permission: AdminPermission): Promise<PlatformAdmin> {
  const admin = await requirePlatformAdmin();
  assertAdminPermission(admin.role, permission);
  return admin;
}

export async function clearAdminSession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(ADMIN_SESSION_COOKIE)?.value;
  if (token) {
    await prisma.adminSession.deleteMany({ where: { tokenHash: sha(token) } });
  }
  jar.delete(ADMIN_SESSION_COOKIE);
}
