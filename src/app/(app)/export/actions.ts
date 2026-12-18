"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { parseCsv, normDate } from "@/lib/csv";
import { parseRub, calcContract, generateSchedule } from "@/lib/money";
import { parseDate, addMonths } from "@/lib/dates";
import { normalizePhone, normalizePassport } from "@/lib/normalize";
import { recalcContract } from "@/lib/contracts";
import { getPlanLimits } from "@/lib/billing";
import { assertNotBlacklisted } from "@/lib/antifraud";

const COLS = ["ФИО", "Телефон", "Паспорт", "Адрес", "Товар", "Цена", "Закупка", "Взнос", "Наценка", "Срок", "Дата договора", "Первый платёж", "Оплачено"];

export async function importContracts(fd: FormData) {
  return act("/export", async (u) => {
    const file = fd.get("file");
    if (!(file instanceof File) || file.size === 0) throw new Error("Выберите CSV-файл");
    if (file.size > 5 * 1024 * 1024) throw new Error("Файл больше 5 МБ");
    const rows = parseCsv(await file.text());
    if (rows.length < 2) throw new Error("В файле нет строк с данными");
    const head = rows[0].map((h) => h.toLowerCase());
    const idx = COLS.map((c) => head.indexOf(c.toLowerCase()));
    for (const req of [0, 1, 4, 5, 9, 10]) if (idx[req] < 0) throw new Error("Нет колонки «" + COLS[req] + "». Скачайте шаблон.");
    const get = (r: string[], i: number) => (idx[i] >= 0 ? r[idx[i]] ?? "" : "");
    const active = await prisma.contract.count({ where: { orgId: u.orgId, status: "ACTIVE" } });
    const planLimits = await getPlanLimits(u.org.plan);
    const limit = planLimits.maxContracts ?? Number.MAX_SAFE_INTEGER;
    let ok = 0;
    const errors: string[] = [];
    for (let n = 1; n < rows.length; n++) {
      const r = rows[n];
      try {
        if (active + ok >= limit) throw new Error("лимит активных договоров тарифа");
        const phone = normalizePhone(get(r, 1));
        if (phone.length < 10) throw new Error("неверный телефон");
        await assertNotBlacklisted({ phone, passport: get(r, 2) }, "клиент в чёрном списке платформы ГораСчёт");
        const price = parseRub(get(r, 5));
        const down = parseRub(get(r, 7));
        const term = parseInt(get(r, 9), 10);
        const markup = parseRub(get(r, 8));
        const start = parseDate(normDate(get(r, 10)));
        const first = get(r, 11) ? parseDate(normDate(get(r, 11))) : addMonths(start, 1);
        const paid = parseRub(get(r, 12));
        const calc = calcContract({ price, downPayment: down, termMonths: term, markupOverride: markup, roundTo: u.org.roundTo });
        if (paid > calc.financed) throw new Error("оплачено больше суммы рассрочки");
        const sched = generateSchedule(calc.financed, term, first, u.org.roundTo);
        await prisma.$transaction(async (tx) => {
          let client = await tx.client.findFirst({ where: { orgId: u.orgId, phone } });
          if (!client) client = await tx.client.create({ data: { orgId: u.orgId, fullName: get(r, 0) || "Без имени", phone, passport: get(r, 2) ? normalizePassport(get(r, 2)) : null, address: get(r, 3) || null, notes: "Импорт" } });
          const org = await tx.organization.update({ where: { id: u.orgId }, data: { nextContractNumber: { increment: 1 } } });
          const c = await tx.contract.create({ data: {
            orgId: u.orgId, number: org.nextContractNumber - 1, clientId: client.id, managerId: u.id, productName: get(r, 4) || "Товар",
            purchasePrice: get(r, 6) ? parseRub(get(r, 6)) : 0, price, downPayment: down, markup: calc.markup, total: calc.total, termMonths: term, startDate: start, firstDueDate: first,
            notes: "Перенесён импортом", schedule: { create: sched.map((s) => ({ index: s.index, dueDate: s.dueDate, amount: s.amount })) },
          } });
          if (down > 0) await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, userId: u.id, kind: "DOWN_PAYMENT", amount: down, date: start, note: "Внесён до переноса в программу" } });
          if (paid > 0) await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, userId: u.id, kind: "MIGRATED", amount: paid, date: start, note: "Оплачено до переноса" } });
          await recalcContract(tx, c.id);
        });
        ok++;
      } catch (e) {
        errors.push("строка " + (n + 1) + ": " + (e instanceof Error ? e.message : String(e)));
      }
    }
    await audit(u, "contract.create", "import", null, { imported: ok, errors: errors.length });
    if (errors.length) throw new Error("Импортировано: " + ok + ". Ошибки — " + errors.slice(0, 8).join("; ") + (errors.length > 8 ? " …" : ""));
    return "/contracts?ok=" + encodeURIComponent("Импортировано договоров: " + ok);
  }, { roles: ["OWNER"], ok: "Импорт завершён" });
}
