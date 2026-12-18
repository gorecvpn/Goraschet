import { createHmac, timingSafeEqual } from "crypto";

export const IMPERSONATION_COOKIE = "goraschet_impersonation";
export const IMPERSONATION_TTL_MS = 2 * 60 * 60 * 1000; // 2 часа
export const IMPERSONATION_HANDOFF_TTL_MS = 60 * 1000; // 60 секунд

export type ImpersonationTokenKind = "handoff" | "session";

export interface ImpersonationPayload {
  kind: ImpersonationTokenKind;
  orgId: string;
  orgName: string;
  adminId: string;
  adminEmail: string;
  exp: number;
}

export function getImpersonationSecret(): string {
  const base =
    process.env.SESSION_SECRET ||
    process.env.ADMIN_SESSION_SECRET ||
    process.env.NEXTAUTH_SECRET ||
    process.env.DATABASE_URL ||
    "goraschet-impersonation-dev-secret";
  return "goraschet:impersonation:v1:" + base;
}

function hmacSign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

export function signImpersonationToken(
  payload: Omit<ImpersonationPayload, "exp">,
  ttlMs: number = IMPERSONATION_TTL_MS,
  nowMs: number = Date.now(),
  secret: string = getImpersonationSecret(),
): string {
  const full: ImpersonationPayload = {
    ...payload,
    exp: nowMs + ttlMs,
  };
  const encoded = Buffer.from(JSON.stringify(full), "utf8").toString("base64url");
  const sig = hmacSign(encoded, secret);
  return encoded + "." + sig;
}

export function verifyImpersonationToken(
  token: string | null | undefined,
  expectedKind: ImpersonationTokenKind,
  nowMs: number = Date.now(),
  secret: string = getImpersonationSecret(),
): ImpersonationPayload | null {
  if (!token || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = hmacSign(encoded, secret);
  const a = Buffer.from(sig, "utf8");
  const b = Buffer.from(expectedSig, "utf8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object") return null;
  const p = parsed as Partial<ImpersonationPayload>;
  if (
    p.kind !== expectedKind ||
    typeof p.orgId !== "string" ||
    !p.orgId ||
    typeof p.orgName !== "string" ||
    typeof p.adminId !== "string" ||
    !p.adminId ||
    typeof p.adminEmail !== "string" ||
    !p.adminEmail ||
    typeof p.exp !== "number" ||
    !Number.isFinite(p.exp)
  ) {
    return null;
  }
  if (p.exp <= nowMs) return null;

  return {
    kind: p.kind,
    orgId: p.orgId,
    orgName: p.orgName,
    adminId: p.adminId,
    adminEmail: p.adminEmail,
    exp: p.exp,
  };
}

export function buildImpersonationEnterUrl(handoffToken: string): string {
  const path = "/api/support/impersonate?token=" + encodeURIComponent(handoffToken);
  const appUrl = (process.env.APP_URL || "").trim().replace(/\/+$/, "");
  if (appUrl) return appUrl + path;
  return path;
}

export function buildAdminCompanyReturnUrl(orgId: string): string {
  const path = "/admin/companies/" + encodeURIComponent(orgId);
  const adminDomain = (process.env.ADMIN_DOMAIN || "").trim().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (adminDomain) return "https://" + adminDomain + path;
  return path;
}
