import {
  buildTelegramPhoneUrl,
  buildWhatsAppUrl,
  formatRubPlain,
  getClientDisplayName,
} from "./remindersPure";

export type ClientMessageTemplateId = "payment_reminder" | "gentle_overdue" | "new_contract";

export interface ClientMessageTemplateInput {
  clientFullName: string;
  clientPhone: string;
  contractNumber: string;
  productName: string;
  total: number; // копейки
  downPayment: number; // копейки
  termMonths: number;
  firstDueDateLabel: string;
  nextPaymentAmount: number; // копейки
  nextPaymentDateLabel: string;
  overdueAmount: number; // копейки
  remaining: number; // копейки
  companyName: string;
}

export interface ClientMessageTemplateItem {
  id: ClientMessageTemplateId;
  title: string;
  shortLabel: string;
  description: string;
  text: string;
  waUrl: string;
  tgUrl: string;
}

/**
 * Генерирует 3 готовых халяльных (Мурабаха) шаблона сообщений для клиента
 * с автоподстановкой данных договора и готовыми ссылками WhatsApp / Telegram.
 */
export function buildClientMessageTemplates(input: ClientMessageTemplateInput): ClientMessageTemplateItem[] {
  const name = getClientDisplayName(input.clientFullName);
  const company = input.companyName.trim() || "ГораСчёт";
  const nextPaySum = formatRubPlain(input.nextPaymentAmount > 0 ? input.nextPaymentAmount : input.remaining);
  const remainingSum = formatRubPlain(Math.max(0, input.remaining));
  const overdueSum = formatRubPlain(Math.max(0, input.overdueAmount));
  const totalSum = formatRubPlain(Math.max(0, input.total));
  const downSum = formatRubPlain(Math.max(0, input.downPayment));

  const paymentReminderText = [
    `Ассаляму алейкум, ${name}!`,
    `Напоминаем о плановом платеже по договору ${input.contractNumber} (${input.productName}):`,
    input.nextPaymentDateLabel
      ? `Дата платежа: ${input.nextPaymentDateLabel} · сумма: ${nextPaySum} ₽.`
      : `Сумма к оплате: ${nextPaySum} ₽.`,
    `Остаток по договору: ${remainingSum} ₽.`,
    `Если платёж уже внесён, просто проигнорируйте это сообщение. С уважением, ${company}.`,
  ].join("\n");

  const gentleOverdueText = [
    `Ассаляму алейкум, ${name}!`,
    `По договору ${input.contractNumber} (${input.productName}) есть неоплаченный платёж на сумму ${input.overdueAmount > 0 ? overdueSum : nextPaySum} ₽ (общий остаток: ${remainingSum} ₽).`,
    `Пожалуйста, свяжитесь с нами — мы всегда готовы пойти навстречу и согласовать удобную дату оплаты.`,
    `С уважением, ${company}.`,
  ].join("\n");

  const newContractLines = [
    `Ассаляму алейкум, ${name}!`,
    `Ваш договор рассрочки (Мурабаха) ${input.contractNumber} успешно оформлен.`,
    `Товар: ${input.productName}.`,
    `Итоговая сумма: ${totalSum} ₽${input.downPayment > 0 ? ` (первый взнос: ${downSum} ₽)` : ""}. Срок: ${input.termMonths} мес.`,
    input.firstDueDateLabel
      ? `Первый плановый платёж: ${input.firstDueDateLabel}${input.nextPaymentAmount > 0 ? ` — ${nextPaySum} ₽` : ""}.`
      : "",
    `Благодарим за доверие! С уважением, ${company}.`,
  ].filter(Boolean);

  const newContractText = newContractLines.join("\n");

  const make = (
    id: ClientMessageTemplateId,
    title: string,
    shortLabel: string,
    description: string,
    text: string,
  ): ClientMessageTemplateItem => ({
    id,
    title,
    shortLabel,
    description,
    text,
    waUrl: buildWhatsAppUrl(input.clientPhone, text),
    tgUrl: buildTelegramPhoneUrl(input.clientPhone, text),
  });

  return [
    make(
      "payment_reminder",
      "Напоминание о платеже",
      "Напоминание",
      "Вежливое напоминание о ближайшем платеже по графику",
      paymentReminderText,
    ),
    make(
      "gentle_overdue",
      "Мягкое напоминание о просрочке",
      "Просрочка",
      "Уважительное сообщение без давления и с предложением согласовать дату",
      gentleOverdueText,
    ),
    make(
      "new_contract",
      "Новый договор",
      "Новый договор",
      "Подтверждение оформления рассрочки по Мурабахе с условиями",
      newContractText,
    ),
  ];
}
