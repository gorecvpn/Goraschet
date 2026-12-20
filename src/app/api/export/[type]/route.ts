import ExcelJS from "exceljs";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { clientScope, contractScope } from "@/lib/access";
import { toCsv } from "@/lib/csv";
import { todayDate, parseDate, toISODate, formatDate } from "@/lib/dates";
import { contractState } from "@/lib/stats";
import { CONTRACT_STATUS_LABEL, PAYMENT_KIND_LABEL } from "@/lib/contracts";
import { CASH_TX_LABEL } from "@/lib/cash";
import { formatPhone } from "@/lib/normalize";
import { audit, ACTION_LABEL } from "@/lib/audit";

export const dynamic = "force-dynamic";

type Sheet = { name: string; header: string[]; rows: (string | number | null)[][] };
const rub = (k: number) => Math.round(k) / 100;

export async function GET(req: Request, ctx: { params: Promise<{ type: string }> }) {
  const u = await getCurrentUser();
  if (!u) return new Response("Нужно войти", { status: 401 });
  const { type } = await ctx.params;
  const url = new URL(req.url);
  const format = url.searchParams.get("format") === "csv" ? "csv" : "xlsx";
  // Список клиентов в CSV доступен всем сотрудникам в пределах их видимости (clientScope).
  if (u.role !== "OWNER" && !(type === "clients" && format === "csv")) return new Response("Только для владельца", { status: 403 });
  const safe = (s: string | null) => { try { return s ? parseDate(s) : null; } catch { return null; } };
  const from = safe(url.searchParams.get("from"));
  const to = safe(url.searchParams.get("to"));
  const range = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } : undefined;
  const today = todayDate();
  const P = u.org.contractPrefix;
  const sheets: Sheet[] = [];
  const want = (k: string) => type === k || type === "full";

  if (type === "import-template") {
    const csv = toCsv([["ФИО", "Телефон", "Паспорт", "Адрес", "Товар", "Цена", "Закупка", "Взнос", "Наценка", "Срок", "Дата договора", "Первый платёж", "Оплачено"], ["Иванов Иван Иванович", "+79280000000", "9600 123456", "г. Грозный", "Смартфон", "60000", "45000", "10000", "10000", "6", "01.10.2026", "01.11.2026", "20000"]]);
    return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename*=UTF-8''" + encodeURIComponent("шаблон-импорта.csv") } });
  }

  if (want("clients")) {
    const list = await prisma.client.findMany({ where: clientScope(u), include: { manager: true }, orderBy: { createdAt: "asc" } });
    sheets.push({ name: "Клиенты", header: ["ФИО", "Телефон", "Доп. телефон", "Паспорт", "Выдан", "Дата рождения", "Адрес", "Работа", "Поручитель", "Менеджер", "Заметки", "Создан"], rows: list.map((c) => [c.fullName, formatPhone(c.phone), c.phone2 ? formatPhone(c.phone2) : "", c.passport, c.passportIssued, c.birthDate ? formatDate(c.birthDate) : "", c.address, c.workplace, c.guarantor, c.manager?.name ?? "", c.notes, formatDate(c.createdAt)]) });
  }
  if (want("contracts") || want("debtors") || want("schedule")) {
    const list = await prisma.contract.findMany({ where: { ...contractScope(u), ...(range && type === "contracts" ? { startDate: range } : {}) }, include: { client: true, schedule: { orderBy: { index: "asc" } }, payments: true, manager: true, investor: true }, orderBy: { number: "asc" } });
    if (want("contracts")) sheets.push({ name: "Договоры", header: ["№", "Дата", "Клиент", "Телефон", "Товар", "Закупка", "Цена", "Взнос", "Наценка", "Сумма", "Срок", "Оплачено", "Остаток", "Просрочено", "Дней просрочки", "Статус", "Менеджер", "Инвестор"], rows: list.map((c) => { const s = contractState(c, today); return [P + c.number, formatDate(c.startDate), c.client.fullName, formatPhone(c.client.phone), c.productName, rub(c.purchasePrice), rub(c.price), rub(c.downPayment), rub(c.markup), rub(c.total), c.termMonths, rub(s.collected), rub(s.remaining), rub(c.status === "ACTIVE" ? s.overdueAmount : 0), c.status === "ACTIVE" ? s.overdueDays : 0, CONTRACT_STATUS_LABEL[c.status], c.manager?.name ?? "", c.investor?.name ?? ""]; }) });
    if (want("schedule")) sheets.push({ name: "Графики", header: ["Договор", "Клиент", "№ платежа", "Дата", "Сумма", "Оплачено", "Дата оплаты"], rows: list.flatMap((c) => c.schedule.map((it) => [P + c.number, c.client.fullName, it.index, formatDate(it.dueDate), rub(it.amount), rub(it.paidAmount), it.paidAt ? formatDate(it.paidAt) : ""])) });
    if (want("debtors")) sheets.push({ name: "Должники", header: ["Договор", "Клиент", "Телефон", "Просрочено", "Дней", "Остаток", "Менеджер"], rows: list.filter((c) => c.status === "ACTIVE").map((c) => ({ c, s: contractState(c, today) })).filter((x) => x.s.overdueAmount > 0).sort((a, b) => b.s.overdueDays - a.s.overdueDays).map(({ c, s }) => [P + c.number, c.client.fullName, formatPhone(c.client.phone), rub(s.overdueAmount), s.overdueDays, rub(s.remaining), c.manager?.name ?? ""]) });
  }
  if (want("payments")) {
    const list = await prisma.payment.findMany({ where: { orgId: u.orgId, ...(range ? { date: range } : {}) }, include: { contract: { include: { client: true } }, cashbox: true, user: true }, orderBy: { date: "asc" } });
    sheets.push({ name: "Оплаты", header: ["Дата", "Договор", "Клиент", "Сумма", "Вид", "Касса", "Принял", "Комментарий"], rows: list.map((p) => [formatDate(p.date), P + p.contract.number, p.contract.client.fullName, rub(p.amount), PAYMENT_KIND_LABEL[p.kind], p.cashbox?.name ?? "", p.user?.name ?? "", p.note]) });
  }
  if (want("cash")) {
    const list = await prisma.cashTransaction.findMany({ where: { orgId: u.orgId, ...(range ? { date: range } : {}) }, include: { cashbox: true, user: true, investor: true }, orderBy: { date: "asc" } });
    sheets.push({ name: "Кассы", header: ["Дата", "Касса", "Операция", "Категория", "Сумма", "Инвестор", "Комментарий", "Кто"], rows: list.map((t) => [formatDate(t.date), t.cashbox.name, CASH_TX_LABEL[t.type], t.category, rub(t.amount), t.investor?.name ?? "", t.note, t.user?.name ?? ""]) });
  }
  if (type === "full") {
    const [inv, logs, bl] = await Promise.all([
      prisma.investor.findMany({ where: { orgId: u.orgId } }),
      prisma.auditLog.findMany({ where: { orgId: u.orgId }, include: { user: true }, orderBy: { createdAt: "asc" } }),
      prisma.blacklistEntry.findMany({ where: { orgId: u.orgId } }),
    ]);
    sheets.push({ name: "Инвесторы", header: ["Имя", "Телефон", "Доля, %", "Заметки"], rows: inv.map((i) => [i.name, i.phone, i.profitShareBp / 100, i.notes]) });
    sheets.push({ name: "Чёрный список", header: ["ФИО", "Телефон", "Паспорт", "Причина", "Долг", "Дата"], rows: bl.map((b) => [b.fullName, b.phone, b.passport, b.reason, b.amountDue ? rub(b.amountDue) : null, formatDate(b.createdAt)]) });
    sheets.push({ name: "Журнал", header: ["Когда", "Кто", "Действие", "Объект", "Подробности"], rows: logs.map((l) => [l.createdAt.toISOString(), l.user?.name ?? "", ACTION_LABEL[l.action] ?? l.action, l.entity, l.details ? JSON.stringify(l.details) : ""]) });
  }
  if (!sheets.length) return new Response("Неизвестный тип выгрузки", { status: 404 });
  await audit(u, "settings.update", "export", null, { type, format });
  const fname = (type === "full" ? "goraschet-vsya-baza" : type === "clients" ? "klienty" : type) + "-" + toISODate(today);
  if (format === "csv") {
    const s = sheets[0];
    return new Response(toCsv([s.header, ...s.rows]), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="' + fname + '.csv"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  }
  const wb = new ExcelJS.Workbook();
  wb.creator = "ГораСчёт";
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.slice(0, 31));
    ws.addRow(s.header).font = { bold: true };
    s.rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((col, i) => { col.width = Math.min(40, Math.max(10, s.header[i]?.length ?? 10) + 4); });
    ws.views = [{ state: "frozen", ySplit: 1 }];
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Response(buf as ArrayBuffer, { headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": "attachment; filename=" + fname + ".xlsx" } });
}
