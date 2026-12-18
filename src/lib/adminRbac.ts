export type AdminRole = "SUPERADMIN" | "MODERATOR" | "FINANCE" | "SUPPORT";

export const ADMIN_ROLES: readonly AdminRole[] = [
  "SUPERADMIN",
  "MODERATOR",
  "FINANCE",
  "SUPPORT",
] as const;

export const ADMIN_ROLE_LABEL: Record<AdminRole, string> = {
  SUPERADMIN: "Супер-админ",
  MODERATOR: "Модератор",
  FINANCE: "Финансист",
  SUPPORT: "Поддержка",
};

export const ADMIN_ROLE_DESC: Record<AdminRole, string> = {
  SUPERADMIN: "Полный доступ ко всем разделам, настройкам, бэкапам и управлению администраторами",
  MODERATOR: "Верификация паспортов, чёрный список, арбитраж по сделкам Мурабаха, физлица и просмотр баннеров",
  FINANCE: "Тарифы, биллинг, счета, доходы и комиссии, подписки компаний и экспорт финансов",
  SUPPORT: "Просмотр компаний, физлиц, сделок, договоров, споров, аудита и режим «войти как компания»",
};

export const ADMIN_ROLE_TONE: Record<AdminRole, "emerald" | "amber" | "sky" | "slate"> = {
  SUPERADMIN: "emerald",
  MODERATOR: "amber",
  FINANCE: "sky",
  SUPPORT: "slate",
};

export type AdminPermission =
  | "dashboard"
  | "verification"
  | "disputes.read"
  | "disputes.write"
  | "people.read"
  | "people.write"
  | "deals.read"
  | "deals.write"
  | "announcements.read"
  | "announcements.write"
  | "billing.read"
  | "billing.write"
  | "revenue.read"
  | "revenue.write"
  | "companies.read"
  | "companies.write"
  | "companies.delete"
  | "contracts.read"
  | "entities.read"
  | "audit.read"
  | "users.manage"
  | "system.manage"
  | "impersonate"
  | "export.billing"
  | "export.all";

const ROLE_PERMISSIONS: Record<AdminRole, ReadonlySet<AdminPermission> | "*"> = {
  SUPERADMIN: "*",
  MODERATOR: new Set<AdminPermission>([
    "dashboard",
    "verification",
    "disputes.read",
    "disputes.write",
    "people.read",
    "people.write",
    "deals.read",
    "deals.write",
    "announcements.read",
  ]),
  FINANCE: new Set<AdminPermission>([
    "dashboard",
    "billing.read",
    "billing.write",
    "revenue.read",
    "revenue.write",
    "companies.read",
    "companies.write",
    "contracts.read",
    "entities.read",
    "export.billing",
  ]),
  SUPPORT: new Set<AdminPermission>([
    "dashboard",
    "companies.read",
    "people.read",
    "deals.read",
    "contracts.read",
    "entities.read",
    "disputes.read",
    "audit.read",
    "impersonate",
  ]),
};

export function isValidAdminRole(role: string | null | undefined): role is AdminRole {
  return typeof role === "string" && (ADMIN_ROLES as readonly string[]).includes(role);
}

export function normalizeAdminRole(role: string | null | undefined): AdminRole {
  if (isValidAdminRole(role)) return role;
  return "SUPPORT";
}

export function hasAdminPermission(role: string | null | undefined, permission: AdminPermission): boolean {
  const normalized = normalizeAdminRole(role);
  const perms = ROLE_PERMISSIONS[normalized];
  if (perms === "*") return true;
  return perms.has(permission);
}

export function assertAdminPermission(role: string | null | undefined, permission: AdminPermission): void {
  const normalized = normalizeAdminRole(role);
  if (!hasAdminPermission(normalized, permission)) {
    throw new Error("Недостаточно прав для роли «" + ADMIN_ROLE_LABEL[normalized] + "»");
  }
}

export const ADMIN_NAV_PERMISSION: Record<string, AdminPermission> = {
  "/admin": "dashboard",
  "/admin/companies": "companies.read",
  "/admin/billing": "billing.read",
  "/admin/promos": "billing.read",
  "/admin/revenue": "revenue.read",
  "/admin/deals": "deals.read",
  "/admin/disputes": "disputes.read",
  "/admin/verification": "verification",
  "/admin/people": "people.read",
  "/admin/clients": "entities.read",
  "/admin/contracts": "contracts.read",
  "/admin/applications": "contracts.read",
  "/admin/payments": "contracts.read",
  "/admin/finance": "entities.read",
  "/admin/entities": "entities.read",
  "/admin/announcements": "announcements.read",
  "/admin/users": "users.manage",
  "/admin/audit": "audit.read",
  "/admin/system": "system.manage",
};

export function canAccessAdminPath(role: string | null | undefined, href: string): boolean {
  const perm = ADMIN_NAV_PERMISSION[href];
  if (!perm) return hasAdminPermission(role, "dashboard");
  return hasAdminPermission(role, perm);
}
