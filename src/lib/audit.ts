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
  "org.register": "Регистрация организации",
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
  "blacklist.add": "Добавлено в чёрный список",
  "blacklist.remove": "Удалено из чёрного списка",
  "settings.update": "Изменены настройки",
  "tariff.update": "Изменены тарифы наценки",
  "subscription.update": "Изменена подписка",
};
