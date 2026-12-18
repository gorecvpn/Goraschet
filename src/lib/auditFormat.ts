import { Prisma } from "@prisma/client";

export type AuditActorFilter = "all" | "admin" | "company";
export type AuditCategoryFilter =
  | "all"
  | "admin"
  | "billing"
  | "verification"
  | "announcements"
  | "company";

export const AUDIT_ACTOR_OPTIONS: { value: AuditActorFilter; label: string }[] = [
  { value: "all", label: "Все исполнители" },
  { value: "admin", label: "Админы платформы" },
  { value: "company", label: "Сотрудники компаний" },
];

export const AUDIT_CATEGORY_OPTIONS: { value: AuditCategoryFilter; label: string }[] = [
  { value: "all", label: "Все категории" },
  { value: "admin", label: "Админ-действия" },
  { value: "billing", label: "Биллинг и тарифы" },
  { value: "verification", label: "Верификация и антифрод" },
  { value: "announcements", label: "Баннеры" },
  { value: "company", label: "Компании и договоры" },
];

const BILLING_PREFIXES = ["admin.plan.", "admin.invoice.", "admin.fee.", "subscription."];
const VERIFICATION_PREFIXES = [
  "admin.person.verify",
  "admin.person.reject_verification",
  "admin.blacklist.",
  "admin.platform_blacklist.",
  "blacklist.",
];
const ANNOUNCEMENT_PREFIXES = ["admin.announcement."];

export function parseAuditActorFilter(raw?: string | null): AuditActorFilter {
  if (raw === "admin" || raw === "company") return raw;
  return "all";
}

export function parseAuditCategoryFilter(raw?: string | null): AuditCategoryFilter {
  if (
    raw === "admin" ||
    raw === "billing" ||
    raw === "verification" ||
    raw === "announcements" ||
    raw === "company"
  ) {
    return raw;
  }
  return "all";
}

/** Преобразует дату YYYY-MM-DD (МСК) в границу Date (startOfDay / endOfDay). */
export function parseMskDayBoundary(raw: string | undefined, endOfDay: boolean): Date | null {
  const s = (raw ?? "").trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const iso = endOfDay ? `${s}T23:59:59.999+03:00` : `${s}T00:00:00.000+03:00`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

export type AuditQueryInput = {
  q?: string;
  orgId?: string;
  actor?: AuditActorFilter;
  category?: AuditCategoryFilter;
  from?: string;
  to?: string;
};

export function buildAuditWhere(input: AuditQueryInput): Prisma.AuditLogWhereInput {
  const and: Prisma.AuditLogWhereInput[] = [];

  const q = (input.q ?? "").trim();
  if (q) {
    and.push({
      OR: [
        { action: { contains: q, mode: "insensitive" } },
        { entity: { contains: q, mode: "insensitive" } },
        { entityId: { contains: q, mode: "insensitive" } },
        { org: { name: { contains: q, mode: "insensitive" } } },
        { user: { name: { contains: q, mode: "insensitive" } } },
        { user: { email: { contains: q, mode: "insensitive" } } },
        { details: { path: ["adminEmail"], string_contains: q } },
      ],
    });
  }

  const orgId = (input.orgId ?? "").trim();
  if (orgId) {
    and.push({ orgId });
  }

  if (input.actor === "admin") {
    and.push({
      userId: null,
      OR: [{ action: { startsWith: "admin." } }, { details: { path: ["adminEmail"], not: Prisma.AnyNull } }],
    });
  } else if (input.actor === "company") {
    and.push({ userId: { not: null } });
  }

  if (input.category === "admin") {
    and.push({ action: { startsWith: "admin." } });
  } else if (input.category === "billing") {
    and.push({ OR: BILLING_PREFIXES.map((p) => ({ action: { startsWith: p } })) });
  } else if (input.category === "verification") {
    and.push({ OR: VERIFICATION_PREFIXES.map((p) => ({ action: { startsWith: p } })) });
  } else if (input.category === "announcements") {
    and.push({ OR: ANNOUNCEMENT_PREFIXES.map((p) => ({ action: { startsWith: p } })) });
  } else if (input.category === "company") {
    and.push({ NOT: { action: { startsWith: "admin." } } });
  }

  const fromDate = parseMskDayBoundary(input.from, false);
  const toDate = parseMskDayBoundary(input.to, true);
  if (fromDate || toDate) {
    and.push({
      createdAt: {
        ...(fromDate ? { gte: fromDate } : {}),
        ...(toDate ? { lte: toDate } : {}),
      },
    });
  }

  return and.length > 0 ? { AND: and } : {};
}

export type AuditActorInfo = {
  kind: "admin" | "company" | "system";
  label: string;
  email: string | null;
};

export function extractAuditActor(log: {
  action: string;
  user: { name: string; email: string } | null;
  details: unknown;
}): AuditActorInfo {
  if (log.user) {
    return { kind: "company", label: log.user.name, email: log.user.email };
  }
  const obj =
    log.details && typeof log.details === "object" && !Array.isArray(log.details)
      ? (log.details as Record<string, unknown>)
      : null;
  const adminEmail =
    typeof obj?.adminEmail === "string"
      ? obj.adminEmail
      : typeof obj?.by === "string" && obj.by.includes("@")
        ? obj.by
        : null;
  if (adminEmail || log.action.startsWith("admin.")) {
    return { kind: "admin", label: "Админ платформы", email: adminEmail };
  }
  return { kind: "system", label: "Система", email: null };
}

const DETAIL_KEY_LABEL: Record<string, string> = {
  ip: "IP",
  totp: "2FA",
  email: "E-mail",
  name: "Имя",
  title: "Заголовок",
  reason: "Причина",
  number: "№",
  code: "Код",
  plan: "Тариф",
  planCode: "Тариф",
  amountRub: "Сумма, ₽",
  feeAmount: "Комиссия",
  periodMonths: "Период, мес.",
  nextStatus: "Статус",
  status: "Статус",
  active: "Активен",
  enabled: "Включено",
  level: "Уровень",
  audience: "Аудитория",
  type: "Тип",
  value: "Значение",
  rawValue: "Значение",
  format: "Формат",
  file: "Файл",
  revoked: "Завершено сессий",
  paidUntil: "Оплачено до",
};

const HIDDEN_DETAIL_KEYS = new Set(["adminId", "adminEmail", "by"]);

/** Превращает JSON details из AuditLog в читаемую компактную строку без сырого JSON. */
export function formatAuditDetails(details: unknown): string {
  if (details == null) return "";
  if (typeof details === "string") return details.slice(0, 180);
  if (typeof details !== "object" || Array.isArray(details)) return String(details).slice(0, 180);

  const entries = Object.entries(details as Record<string, unknown>).filter(
    ([k, v]) => !HIDDEN_DETAIL_KEYS.has(k) && v !== undefined && v !== null && v !== "",
  );
  if (entries.length === 0) return "";

  const parts: string[] = [];
  for (const [key, val] of entries.slice(0, 6)) {
    const label = DETAIL_KEY_LABEL[key] ?? key;
    let formatted: string;
    if (typeof val === "boolean") {
      formatted = val ? "да" : "нет";
    } else if (typeof val === "number") {
      formatted = val.toLocaleString("ru-RU");
    } else if (typeof val === "object") {
      formatted = JSON.stringify(val);
    } else {
      formatted = String(val);
    }
    if (formatted.length > 60) formatted = formatted.slice(0, 57) + "…";
    parts.push(`${label}: ${formatted}`);
  }
  if (entries.length > 6) parts.push(`+${entries.length - 6}`);
  return parts.join(" · ");
}
