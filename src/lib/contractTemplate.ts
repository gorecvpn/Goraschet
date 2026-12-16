import { formatRub } from "./money";
import { formatDate } from "./dates";
import { formatPhone } from "./normalize";

export const TEMPLATE_VARS: [string, string][] = [
  ["{company}", "название компании"], ["{number}", "номер договора"], ["{date}", "дата договора"],
  ["{client}", "ФИО клиента"], ["{phone}", "телефон клиента"], ["{passport}", "паспорт"], ["{passport_issued}", "кем выдан"], ["{address}", "адрес клиента"],
  ["{product}", "товар"], ["{product_details}", "описание товара"], ["{price}", "цена товара"], ["{markup}", "наценка"], ["{total}", "сумма договора"],
  ["{down}", "первый взнос"], ["{financed}", "сумма в рассрочку"], ["{term}", "срок, мес."], ["{monthly}", "ежемесячный платёж"],
  ["{first_date}", "дата первого платежа"], ["{schedule}", "таблица графика"], ["{guarantors}", "поручители"],
];

export const DEFAULT_TEMPLATE = "ДОГОВОР КУПЛИ-ПРОДАЖИ ТОВАРА В РАССРОЧКУ № {number}\n\nДата: {date}\n\nПродавец: {company}.\nПокупатель: {client}, паспорт {passport}, выдан {passport_issued}, адрес: {address}, телефон {phone}.\n\n1. Предмет договора\n1.1. Продавец, являясь собственником товара, продаёт, а Покупатель покупает товар: {product}. {product_details}\n1.2. Цена товара — {price}. Наценка продавца — {markup}. Итоговая цена товара по договору — {total}.\n1.3. Итоговая цена определена в день заключения договора и не изменяется в течение всего срока, в том числе при задержке оплаты. Проценты и неустойки договором не предусмотрены.\n\n2. Порядок оплаты\n2.1. В день подписания Покупатель вносит первый взнос — {down}.\n2.2. Оставшуюся сумму {financed} Покупатель оплачивает в течение {term} мес. по графику (ежемесячный платёж — {monthly}, первый платёж — {first_date}):\n\n{schedule}\n\n2.3. Покупатель вправе погасить остаток досрочно. Продавец по своему усмотрению может предоставить скидку при досрочном погашении.\n2.4. Перенос даты платежа возможен по согласованию сторон без увеличения итоговой цены.\n\n3. Прочие условия\n3.1. Товар передаётся Покупателю в день подписания договора, риск случайной гибели переходит к Покупателю с момента передачи.\n3.2. Поручители: {guarantors}.\n3.3. Споры решаются путём переговоров, а при недостижении согласия — в порядке, установленном законодательством РФ.\n\nПродавец: ____________ / {company} /        Покупатель: ____________ / {client} /";

export interface TemplateContract {
  number: string; startDate: Date; firstDueDate: Date; productName: string; productDetails: string | null;
  price: number; markup: number; total: number; downPayment: number; termMonths: number;
  schedule: { index: number; dueDate: Date; amount: number }[];
  guarantors: { fullName: string; phone: string; relation?: string | null }[];
  client: { fullName: string; phone: string; passport: string | null; passportIssued: string | null; address: string | null };
  company: string;
}

export function renderContract(tpl: string | null | undefined, c: TemplateContract): string {
  const schedule = c.schedule.map((s) => s.index + ". " + formatDate(s.dueDate) + " — " + formatRub(s.amount)).join("\n");
  const vars: Record<string, string> = {
    company: c.company, number: c.number, date: formatDate(c.startDate),
    client: c.client.fullName, phone: formatPhone(c.client.phone), passport: c.client.passport ?? "________", passport_issued: c.client.passportIssued ?? "________", address: c.client.address ?? "________",
    product: c.productName, product_details: c.productDetails ?? "", price: formatRub(c.price), markup: formatRub(c.markup), total: formatRub(c.total),
    down: formatRub(c.downPayment), financed: formatRub(c.total - c.downPayment), term: String(c.termMonths), monthly: formatRub(c.schedule[0]?.amount ?? 0),
    first_date: formatDate(c.firstDueDate), schedule,
    guarantors: c.guarantors.length ? c.guarantors.map((g) => g.fullName + " (" + formatPhone(g.phone) + (g.relation ? ", " + g.relation : "") + ")").join("; ") : "нет",
  };
  return (tpl && tpl.trim() ? tpl : DEFAULT_TEMPLATE).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
