import { parseRub, parsePercentBp } from "./money";
import { parseDate } from "./dates";

export const str = (fd: FormData, k: string): string => {
  const v = (fd.get(k) ?? "").toString().trim();
  if (!v) throw new Error("Заполните поле: " + (LABELS[k] ?? k));
  return v;
};
export const opt = (fd: FormData, k: string): string | null => {
  const v = (fd.get(k) ?? "").toString().trim();
  return v || null;
};
export const money = (fd: FormData, k: string): number => parseRub(opt(fd, k));
export const optMoney = (fd: FormData, k: string): number | null => (opt(fd, k) == null ? null : parseRub(opt(fd, k)));
export const percent = (fd: FormData, k: string): number => parsePercentBp(opt(fd, k));
export const int = (fd: FormData, k: string, def?: number): number => {
  const v = opt(fd, k);
  if (v == null) {
    if (def !== undefined) return def;
    throw new Error("Заполните поле: " + (LABELS[k] ?? k));
  }
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) throw new Error("Неверное число: " + v);
  return n;
};
export const date = (fd: FormData, k: string): Date => parseDate(str(fd, k));
export const optDate = (fd: FormData, k: string): Date | null => (opt(fd, k) ? parseDate(opt(fd, k)!) : null);
export const bool = (fd: FormData, k: string): boolean => {
  const v = fd.get(k);
  return v === "on" || v === "true" || v === "1";
};

const LABELS: Record<string, string> = {
  fullName: "ФИО", phone: "Телефон", name: "Название", email: "E-mail", password: "Пароль",
  productName: "Товар", price: "Цена", termMonths: "Срок", startDate: "Дата договора", firstDueDate: "Дата первого платежа",
  amount: "Сумма", date: "Дата", title: "Заголовок", body: "Текст сообщения", cashboxId: "Касса", clientId: "Клиент", reason: "Причина", company: "Название компании",
};
