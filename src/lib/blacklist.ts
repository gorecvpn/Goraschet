import { prisma } from "./db";
import { normalizePhone, normalizePassport } from "./normalize";

export interface BlacklistHit { id: string; own: boolean; reason: string; amountDue: number | null; createdAt: Date; fullName: string | null; matchedBy: string[] }

/**
 * Проверка по общему чёрному списку. Другие компании видят только причину, сумму и дату —
 * название компании, которая добавила запись, не раскрывается.
 */
export async function checkBlacklist(orgId: string, phone?: string | null, passport?: string | null): Promise<BlacklistHit[]> {
  const p = normalizePhone(phone);
  const pass = normalizePassport(passport);
  const or = [] as { phone?: string; passport?: string }[];
  if (p.length >= 10) or.push({ phone: p });
  if (pass.length >= 6) or.push({ passport: pass });
  if (!or.length) return [];
  const rows = await prisma.blacklistEntry.findMany({ where: { OR: or, org: { blacklistEnabled: true } }, orderBy: { createdAt: "desc" } });
  return rows.map((r) => ({
    id: r.id,
    own: r.orgId === orgId,
    reason: r.reason,
    amountDue: r.amountDue,
    createdAt: r.createdAt,
    fullName: r.orgId === orgId ? r.fullName : null,
    matchedBy: [r.phone && r.phone === p ? "телефон" : "", r.passport && r.passport === pass ? "паспорт" : ""].filter(Boolean),
  }));
}

export const CONSENT_TEMPLATE = "Я, {client}, паспорт {passport}, даю согласие {company} на передачу моих ФИО, номера телефона, паспортных данных и сведений о неисполнении обязательств по договору рассрочки в общий список неплательщиков сервиса учёта рассрочки для проверки другими продавцами. Согласие действует до полного исполнения обязательств и может быть отозвано письменным заявлением.\n\nДата: ____________   Подпись: ____________";
