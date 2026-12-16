import type { Prisma, Role } from "@prisma/client";
import { canWrite } from "./subscription";

type U = { id: string; orgId: string; role: Role; seeAllClients?: boolean; canDelete?: boolean; org: { subscriptionStatus: "TRIAL" | "ACTIVE" | "EXPIRED" | "BLOCKED"; trialEndsAt: Date; paidUntil: Date | null } };

export const ROLE_LABEL: Record<Role, string> = { OWNER: "Владелец", MANAGER: "Менеджер", CASHIER: "Кассир" };

/** Закупочные цены, прибыль и инвесторы — только владелец. */
export const canSeeFinance = (u: U) => u.role === "OWNER";
export const canManageContracts = (u: U) => u.role === "OWNER" || u.role === "MANAGER";

/** Менеджер видит только своих клиентов; владелец и кассир — всех. */
export const canDelete = (u: U) => u.role === "OWNER" || !!u.canDelete;

export function clientScope(u: U): Prisma.ClientWhereInput {
  return u.role === "MANAGER" && !u.seeAllClients ? { orgId: u.orgId, managerId: u.id } : { orgId: u.orgId };
}
export function contractScope(u: U): Prisma.ContractWhereInput {
  return u.role === "MANAGER" && !u.seeAllClients ? { orgId: u.orgId, managerId: u.id } : { orgId: u.orgId };
}
/** Кассир видит только кассы, где он ответственный. */
export function cashboxScope(u: U): Prisma.CashboxWhereInput {
  return u.role === "CASHIER" ? { orgId: u.orgId, responsibleUserId: u.id, archived: false } : { orgId: u.orgId, archived: false };
}

export class AccessError extends Error {}

export function assertWritable(u: U) {
  if (!canWrite(u.org)) throw new AccessError("Подписка закончилась: доступен только просмотр и выгрузка данных");
}
export function assertRole(u: U, roles: Role[]) {
  if (!roles.includes(u.role)) throw new AccessError("Недостаточно прав");
}
