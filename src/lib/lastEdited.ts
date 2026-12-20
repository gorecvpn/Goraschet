import { prisma } from "./db";

export interface LastEditedInfo {
  actor: string;
  at: Date;
  action?: string;
}

const moscowFormatter = new Intl.DateTimeFormat("ru-RU", {
  timeZone: "Europe/Moscow",
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export function formatMoscowDateTime(date: Date): string {
  const parts = moscowFormatter.formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("day")}.${get("month")}.${get("year")} ${get("hour")}:${get("minute")}`;
}

export function formatLastEdited(info: LastEditedInfo | null | undefined): string | null {
  if (!info || !(info.at instanceof Date) || Number.isNaN(info.at.getTime())) return null;
  const actor = info.actor.trim() || "Система";
  return `Последнее изменение: ${actor} · ${formatMoscowDateTime(info.at)}`;
}

export async function getLastEdited(
  orgId: string,
  entity: "client" | "contract" | "payment",
  entityId: string,
): Promise<LastEditedInfo | null> {
  const row = await prisma.auditLog.findFirst({
    where: { orgId, entity, entityId },
    orderBy: { createdAt: "desc" },
    select: {
      action: true,
      createdAt: true,
      user: { select: { name: true } },
    },
  });
  if (!row) return null;
  return {
    actor: row.user?.name?.trim() || "Система",
    at: row.createdAt,
    action: row.action,
  };
}

export async function getLastEditedMap(
  orgId: string,
  entity: "client" | "contract" | "payment",
  entityIds: string[],
): Promise<Map<string, LastEditedInfo>> {
  const result = new Map<string, LastEditedInfo>();
  if (entityIds.length === 0) return result;
  const uniqueIds = Array.from(new Set(entityIds));
  const rows = await prisma.auditLog.findMany({
    where: { orgId, entity, entityId: { in: uniqueIds } },
    orderBy: { createdAt: "desc" },
    select: {
      entityId: true,
      action: true,
      createdAt: true,
      user: { select: { name: true } },
    },
    take: Math.min(uniqueIds.length * 4, 2000),
  });
  for (const row of rows) {
    if (!row.entityId || result.has(row.entityId)) continue;
    result.set(row.entityId, {
      actor: row.user?.name?.trim() || "Система",
      at: row.createdAt,
      action: row.action,
    });
  }
  return result;
}
