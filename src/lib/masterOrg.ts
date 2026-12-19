export interface MasterOrgSummary {
  id: string;
  name: string;
  city: string | null;
  isMasterOrg: boolean;
  isHome: boolean;
  isCurrent: boolean;
  createdAt: string;
  ownerName: string | null;
  ownerEmail: string | null;
  ownerPhone: string | null;
  clientsCount: number;
  activeContractsCount: number;
  overdueContractsCount: number;
}

export function isMasterOwnerAccount(user: { role: string; org: { isMasterOrg: boolean } }): boolean {
  return user.role === "OWNER" && user.org.isMasterOrg === true;
}

export function resolveEffectiveOrgContext<T extends { id: string }>(params: {
  isMasterOwner: boolean;
  homeOrg: T;
  actingOrgId: string | null | undefined;
  actingOrg: T | null | undefined;
}): {
  effectiveOrg: T;
  isActingInOtherOrg: boolean;
  shouldClearActingOrg: boolean;
} {
  const { isMasterOwner, homeOrg, actingOrgId, actingOrg } = params;
  if (!isMasterOwner) {
    return {
      effectiveOrg: homeOrg,
      isActingInOtherOrg: false,
      shouldClearActingOrg: Boolean(actingOrgId),
    };
  }
  if (!actingOrgId || actingOrgId === homeOrg.id) {
    return {
      effectiveOrg: homeOrg,
      isActingInOtherOrg: false,
      shouldClearActingOrg: actingOrgId === homeOrg.id,
    };
  }
  if (actingOrg && actingOrg.id === actingOrgId) {
    return {
      effectiveOrg: actingOrg,
      isActingInOtherOrg: true,
      shouldClearActingOrg: false,
    };
  }
  return {
    effectiveOrg: homeOrg,
    isActingInOtherOrg: false,
    shouldClearActingOrg: true,
  };
}

export function resolveSwitchTarget(params: {
  isMasterOwner: boolean;
  homeOrgId: string;
  requestedOrgId: string | null;
  targetExists: boolean;
}):
  | { ok: true; nextActingOrgId: string | null; isActingInOtherOrg: boolean }
  | { ok: false; status: 403 | 404; error: string } {
  if (!params.isMasterOwner) {
    return { ok: false, status: 403, error: "Forbidden" };
  }
  const normalized = params.requestedOrgId?.trim() || null;
  if (!normalized || normalized === params.homeOrgId) {
    return { ok: true, nextActingOrgId: null, isActingInOtherOrg: false };
  }
  if (!params.targetExists) {
    return { ok: false, status: 404, error: "Компания не найдена" };
  }
  return { ok: true, nextActingOrgId: normalized, isActingInOtherOrg: true };
}

export function sortMasterOrgs<T extends { id: string; createdAt: Date | string }>(
  orgs: readonly T[],
  homeOrgId: string,
): T[] {
  return [...orgs].sort((a, b) => {
    if (a.id === homeOrgId && b.id !== homeOrgId) return -1;
    if (b.id === homeOrgId && a.id !== homeOrgId) return 1;
    const ta = new Date(a.createdAt).getTime();
    const tb = new Date(b.createdAt).getTime();
    return tb - ta;
  });
}

export function filterMasterOrgs(orgs: readonly MasterOrgSummary[], query: string): MasterOrgSummary[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...orgs];
  const digits = q.replace(/\D+/g, "");
  return orgs.filter((o) => {
    if (o.name.toLowerCase().includes(q)) return true;
    if (o.city && o.city.toLowerCase().includes(q)) return true;
    if (o.ownerName && o.ownerName.toLowerCase().includes(q)) return true;
    if (o.ownerEmail && o.ownerEmail.toLowerCase().includes(q)) return true;
    if (o.ownerPhone) {
      if (o.ownerPhone.toLowerCase().includes(q)) return true;
      if (digits.length >= 3 && o.ownerPhone.replace(/\D+/g, "").includes(digits)) return true;
    }
    return false;
  });
}
