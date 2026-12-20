import type { Prisma, Role } from "@prisma/client";

type U = { id: string; orgId: string; role: Role; seeAllClients?: boolean; canDelete?: boolean };

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Владелец",
  MANAGER: "Менеджер",
  CASHIER: "Кассир",
  COLLECTOR: "Взыскатель",
};

/** Закупочные цены, прибыль и инвесторы — только владелец. */
export const canSeeFinance = (u: U) => u.role === "OWNER";
export const canManageContracts = (u: U) => u.role === "OWNER" || u.role === "MANAGER";
/** Принимать оплаты могут все, кроме взыскателя. */
export const canTakePayments = (u: U) => u.role !== "COLLECTOR";
/** Кто принимает оплаты (для проверки в серверных действиях). */
export const PAYMENT_ROLES: Role[] = ["OWNER", "MANAGER", "CASHIER"];

/** Менеджер видит только своих клиентов; владелец и кассир — всех. */
export const canDelete = (u: U) => u.role === "OWNER" || !!u.canDelete;

export function clientScope(u: U): Prisma.ClientWhereInput {
  return u.role === "MANAGER" && !u.seeAllClients ? { orgId: u.orgId, managerId: u.id } : { orgId: u.orgId };
}
export function contractScope(u: U): Prisma.ContractWhereInput {
  return u.role === "MANAGER" && !u.seeAllClients ? { orgId: u.orgId, managerId: u.id } : { orgId: u.orgId };
}
/** Ограниченный менеджер не видит заявки, уже оформленные в чужие договоры. */
export function applicationScope(u: U): Prisma.ApplicationWhereInput {
  return u.role === "MANAGER" && !u.seeAllClients
    ? { orgId: u.orgId, OR: [{ contractId: null }, { contract: contractScope(u) }] }
    : { orgId: u.orgId };
}
/** Кассир видит только кассы, где он ответственный. */
export function cashboxScope(u: U): Prisma.CashboxWhereInput {
  if (u.role === "COLLECTOR") return { orgId: u.orgId, id: "__none__" };
  return u.role === "CASHIER" ? { orgId: u.orgId, responsibleUserId: u.id, archived: false } : { orgId: u.orgId, archived: false };
}

export class AccessError extends Error {}

export function assertRole(u: U, roles: Role[]) {
  if (!roles.includes(u.role)) throw new AccessError("Недостаточно прав");
}
