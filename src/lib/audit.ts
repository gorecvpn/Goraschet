import type { Prisma } from "@prisma/client";
import type { Tx } from "./db";
import { prisma } from "./db";

export async function audit(
  u: { id: string; orgId: string } | { orgId: string; id: null },
  action: string,
  entity: string,
  entityId?: string | null,
  details?: Prisma.InputJsonValue,
  tx: Tx = prisma,
) {
  await tx.auditLog.create({ data: { orgId: u.orgId, userId: u.id, action, entity, entityId: entityId ?? null, details } });
}

export const ACTION_LABEL: Record<string, string> = {
  "promo.redeem": "Компания активировала промокод",
  "org.register": "Регистрация организации",
  "app.feedback": "Оценка приложения",
  "user.login": "Вход",
  "user.create": "Добавлен сотрудник",
  "user.update": "Изменён сотрудник",
  "client.create": "Добавлен клиент",
  "client.update": "Изменён клиент",
  "client.delete": "Удалён клиент",
  "contract.create": "Оформлен договор",
  "contract.update": "Изменён договор",
  "contract.cancel": "Договор отменён",
  "contract.payoff": "Досрочное погашение",
  "contract.photo_upload": "Загружено фото договора",
  "contract.photo_delete": "Удалено фото договора",
  "payment.create": "Принята оплата",
  "payment.delete": "Оплата удалена",
  "cash.expense": "Расход",
  "cash.deposit": "Внесение в кассу",
  "cash.withdrawal": "Изъятие из кассы",
  "cash.transfer": "Перевод между кассами",
  "cashbox.create": "Создана касса",
  "cashbox.update": "Изменена касса",
  "investor.create": "Добавлен инвестор",
  "investor.tx": "Движение по инвестору",
  "investor.update": "Изменён инвестор",
  "investor.funding": "Распределение договора между инвесторами",
  "investor.payout": "Выплата инвестору",
  "supplier.create": "Добавлен поставщик",
  "supplier.update": "Изменён поставщик",
  "supplier.payment": "Оплата поставщику",
  "stage.update": "Изменены стадии договоров",
  "message.reply": "Ответ клиенту",
  "message.client": "Обращение клиента",
  "salary.approve": "Утверждено начисление зарплаты",
  "contact.create": "Работа с должником",
  "reminder.send": "Напоминание",
  "reminders.manual_run": "Запуск напоминаний вручную",
  "digest.telegram_send": "Утренний дайджест в Telegram",
  "backup.json_download": "Скачан бэкап (JSON)",
  "backup.xlsx_download": "Скачан бэкап (Excel)",
  "backup.1c_download": "Скачан бэкап (1С)",
  "backup.telegram_send": "Отправка бэкапа в Telegram",
  "blacklist.add": "Добавлено в чёрный список",
  "blacklist.remove": "Удалено из чёрного списка",
  "settings.update": "Изменены настройки",
  "tariff.create": "Создан тариф наценки",
  "tariff.update": "Изменён тариф наценки",
  "tariff.delete": "Удалён тариф наценки",
  "p2p.offer.submit": "Отправлено предложение по сделке Мурабаха",
  "p2p.offer.withdraw": "Отозвано предложение по сделке Мурабаха",
  "p2p.buyout.paid": "Выкуп у продавца по сделке Мурабаха оплачен",
  "p2p.contract.create": "Оформлен договор по сделке Мурабаха",
};

export type AuditFieldChange = { from: unknown; to: unknown };

/** Возвращает карту изменившихся полей { field: { from, to } }. */
export function diffFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
  keys: readonly (keyof T)[],
): Record<string, AuditFieldChange> {
  const changes: Record<string, AuditFieldChange> = {};
  for (const k of keys) {
    if (!(k in after)) continue;
    const prev = before[k] ?? null;
    const next = after[k] ?? null;
    if (JSON.stringify(prev) !== JSON.stringify(next)) {
      changes[String(k)] = { from: prev, to: next };
    }
  }
  return changes;
}

export type AuditEntityCategory = "all" | "contract" | "payment" | "tariff" | "client" | "settings" | "other";

export function auditEntityCategory(entity: string, action: string): Exclude<AuditEntityCategory, "all"> {
  if (entity === "contract" || action.startsWith("contract.")) return "contract";
  if (entity === "payment" || action.startsWith("payment.")) return "payment";
  if (entity === "tariff" || action.startsWith("tariff.")) return "tariff";
  if (entity === "client" || action.startsWith("client.")) return "client";
  if (entity === "organization" || action.startsWith("settings.") || action.startsWith("backup.") || action.startsWith("digest.")) return "settings";
  return "other";
}

const FIELD_LABEL: Record<string, string> = {
  name: "Название",
  minMonths: "Мин. срок (мес.)",
  maxMonths: "Макс. срок (мес.)",
  markupBp: "Наценка",
  minDownBp: "Мин. первый взнос",
  base: "База наценки",
  isDefault: "По умолчанию",
  allowOverride: "Своя наценка",
  active: "Активен",
  productDetails: "Описание товара",
  notes: "Заметки",
  purchasePrice: "Цена закупки",
  managerId: "Менеджер",
  investorId: "Инвестор",
  supplierId: "Поставщик",
  guarantors: "Поручители",
};

function fmtKopecks(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? "");
  return (n / 100).toLocaleString("ru-RU", { minimumFractionDigits: 0, maximumFractionDigits: 2 }) + " ₽";
}

function fmtBp(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v ?? "");
  return (n / 100).toFixed(2).replace(/\.00$/, "") + "%";
}

function fmtFieldVal(key: string, v: unknown): string {
  if (v == null || v === "") return "—";
  if (typeof v === "boolean") return v ? "да" : "нет";
  if (key === "markupBp" || key === "minDownBp") return fmtBp(v);
  if (key === "purchasePrice" || key === "amount" || key === "total" || key === "paid" || key === "discount" || key === "forgiven") {
    return fmtKopecks(v);
  }
  if (key === "base") return v === "PRICE" ? "от цены" : "от остатка";
  if (Array.isArray(v)) return v.length + " шт.";
  return String(v);
}

/** Читаемое описание поля details из AuditLog для владельца компании. */
export function formatAuditDetails(details: unknown): string {
  if (!details || typeof details !== "object" || Array.isArray(details)) {
    return details != null ? String(details) : "";
  }
  const d = details as Record<string, unknown>;
  const parts: string[] = [];

  if (d.number != null) parts.push("Договор №" + d.number);
  else if (d.contract != null) parts.push("Договор №" + d.contract);

  if (typeof d.client === "string" && d.client) parts.push(d.client);
  if (typeof d.name === "string" && d.name) parts.push("«" + d.name + "»");
  if (d.amount != null) parts.push("сумма " + fmtKopecks(d.amount));
  if (d.total != null) parts.push("итого " + fmtKopecks(d.total));
  if (d.paid != null) parts.push("оплачено " + fmtKopecks(d.paid));
  if (d.discount != null && Number(d.discount) > 0) parts.push("скидка " + fmtKopecks(d.discount));
  if (d.forgiven != null) parts.push("прощено " + fmtKopecks(d.forgiven));
  if (typeof d.cashbox === "string" && d.cashbox) parts.push("касса: " + d.cashbox);
  if (typeof d.date === "string" && d.date) parts.push("дата: " + d.date);
  if (d.markupBp != null && !d.changes) parts.push("наценка " + fmtBp(d.markupBp));
  if (d.minMonths != null && d.maxMonths != null && !d.changes) parts.push("срок " + d.minMonths + "–" + d.maxMonths + " мес.");
  if (typeof d.reason === "string" && d.reason) parts.push("причина: " + d.reason);
  if (typeof d.stage === "string") parts.push("стадия: " + d.stage);
  if (typeof d.postpone === "string") parts.push("отсрочка: " + d.postpone);
  if (d.payDay != null) parts.push("день оплаты: " + d.payDay);
  if (typeof d.note === "string" && d.note) parts.push("комментарий: " + d.note);

  if (d.changes && typeof d.changes === "object" && !Array.isArray(d.changes)) {
    const chParts: string[] = [];
    for (const [k, raw] of Object.entries(d.changes as Record<string, unknown>)) {
      if (raw && typeof raw === "object" && "from" in raw && "to" in raw) {
        const pair = raw as { from: unknown; to: unknown };
        const label = FIELD_LABEL[k] ?? k;
        chParts.push(label + ": " + fmtFieldVal(k, pair.from) + " → " + fmtFieldVal(k, pair.to));
      }
    }
    if (chParts.length) parts.push(chParts.join("; "));
  }

  return parts.length ? parts.join(" · ") : JSON.stringify(details);
}
