/* Демо-данные: организация «Демо-рассрочка» с владельцем, менеджером, кассиром,
   клиентами, договорами (в т.ч. с просрочкой), инвестором, заявками и товарами.
   Запуск: npm run db:seed. Повторный запуск ничего не меняет, если демо-организация уже есть. */
import bcrypt from "bcryptjs";
import { randomBytes } from "crypto";
import { PrismaClient, type MarkupPeriod, type Client } from "@prisma/client";
import { calcContract, generateSchedule, scoreApplication } from "../src/lib/money";
import { todayDate, addMonths, addDays } from "../src/lib/dates";
import { recalcContract } from "../src/lib/contracts";

const prisma = new PrismaClient();
const RUB = (r: number) => Math.round(r * 100);
const DEMO_PASSWORD = process.env.SEED_PASSWORD || "demo12345";

async function main() {
  if (await prisma.organization.findUnique({ where: { code: "demo" } })) {
    console.log("Демо-организация уже есть — пропускаю.");
    return;
  }
  const today = todayDate();
  const hash = await bcrypt.hash(DEMO_PASSWORD, 10);

  const org = await prisma.organization.create({
    data: {
      name: "Демо-рассрочка", code: "demo", phone: "+79280000000", email: "demo@goraschet.local",
      subscriptionStatus: "ACTIVE", plan: "pro", trialEndsAt: addDays(today, 7), paidUntil: addDays(today, 365),
      contractPrefix: "Д-", blacklistEnabled: true, storefrontEnabled: true, storefrontTitle: "Техника в рассрочку без процентов",
      storefrontText: "Наценка известна сразу и не меняется. Без штрафов и переплат за просрочку.",
      requisites: ["Карта Сбербанк 2202 **** **** 1234, получатель Ахмед А.", "Т-Банк по номеру +7 928 000-00-00"],
      remindersEnabled: true,
    },
  });
  const owner = await prisma.user.create({ data: { orgId: org.id, name: "Ахмед (владелец)", email: "demo@goraschet.local", phone: "+79280000000", passwordHash: hash, role: "OWNER", isSuperAdmin: true, canDelete: true, seeAllClients: true } });
  const manager = await prisma.user.create({ data: { orgId: org.id, name: "Марьям (менеджер)", email: "manager@goraschet.local", passwordHash: hash, role: "MANAGER", monthlySalary: RUB(45000) } });
  const cashier = await prisma.user.create({ data: { orgId: org.id, name: "Руслан (кассир)", email: "kassir@goraschet.local", passwordHash: hash, role: "CASHIER", monthlySalary: RUB(35000) } });

  const cash = await prisma.cashbox.create({ data: { orgId: org.id, name: "Наличные", responsibleUserId: cashier.id } });
  const card = await prisma.cashbox.create({ data: { orgId: org.id, name: "Карта", responsibleUserId: owner.id } });
  await prisma.expenseCategory.createMany({ data: ["Аренда", "Реклама", "Зарплата", "Связь", "Прочее"].map((name) => ({ orgId: org.id, name })) });

  const tShort = await prisma.tariff.create({ data: { orgId: org.id, name: "Короткая (1–2 мес.)", minMonths: 1, maxMonths: 2, markupBp: 1000, period: "TERM", base: "REMAINDER" } });
  const tStd = await prisma.tariff.create({ data: { orgId: org.id, name: "Стандарт (3–6 мес.)", minMonths: 3, maxMonths: 6, markupBp: 2400, period: "TERM", base: "REMAINDER", isDefault: true, allowOverride: true } });
  const tLong = await prisma.tariff.create({ data: { orgId: org.id, name: "Длинная (7–12 мес., взнос от 20%)", minMonths: 7, maxMonths: 12, markupBp: 3500, period: "TERM", base: "REMAINDER", minDownBp: 2000 } });
  void tShort;

  await prisma.product.createMany({
    data: [
      { orgId: org.id, name: "Смартфон Galaxy A55 8/256", purchasePrice: RUB(32000), price: RUB(38990), stock: 5, inStorefront: true, description: "Новый, гарантия 1 год" },
      { orgId: org.id, name: "Холодильник двухкамерный", purchasePrice: RUB(45000), price: RUB(54900), stock: 2, inStorefront: true },
      { orgId: org.id, name: "Ноутбук 15.6\" Ryzen 5", purchasePrice: RUB(52000), price: RUB(62500), stock: 3, inStorefront: true },
      { orgId: org.id, name: "Стиральная машина 7 кг", purchasePrice: RUB(28000), price: RUB(34900), stock: 4, inStorefront: true },
    ],
  });

  const investor = await prisma.investor.create({ data: { orgId: org.id, name: "Абдулла Х.", phone: "+79281112233", profitShareBp: 5000, notes: "Партнёрство по прибыли 50/50 (мудараба)" } });

  // начальный капитал
  await prisma.cashTransaction.createMany({
    data: [
      { orgId: org.id, cashboxId: cash.id, type: "DEPOSIT", amount: RUB(400000), date: addMonths(today, -9), note: "Вложение владельца", userId: owner.id },
      { orgId: org.id, cashboxId: card.id, type: "INVESTOR_IN", amount: RUB(300000), date: addMonths(today, -9), note: "Вложение инвестора", investorId: investor.id, userId: owner.id },
    ],
  });

  const clientsData = [
    { fullName: "Магомедов Али Русланович", phone: "+79281234501", passport: "8212 345678", address: "г. Грозный, ул. Ленина, 10", workplace: "ООО «СтройДом», прораб" },
    { fullName: "Алиева Патимат Магомедовна", phone: "+79281234502", passport: "8213 456789", address: "г. Каспийск, ул. Мира, 5" },
    { fullName: "Гасанов Шамиль Ибрагимович", phone: "+79281234503", passport: "8214 567890", workplace: "Такси, водитель" },
    { fullName: "Исмаилова Аминат Рашидовна", phone: "+79281234504", passport: "8215 678901" },
    { fullName: "Курбанов Тимур Ахмедович", phone: "+79281234505", passport: "8216 789012", workplace: "ИП, магазин" },
    { fullName: "Омаров Расул Гаджиевич", phone: "+79281234506" },
  ];
  const clients: Client[] = [];
  for (const [i, c] of clientsData.entries()) {
    clients.push(await prisma.client.create({ data: { orgId: org.id, ...c, managerId: i % 2 === 0 ? manager.id : null, publicToken: randomBytes(16).toString("hex") } }));
  }

  let number = 1;
  async function contract(o: { client: Client; product: string; purchase: number; price: number; down: number; months: number; startMonthsAgo: number; markupBp: number; period?: MarkupPeriod; tariffId?: string; paidCount: number; investorId?: string; migrated?: boolean; managerId?: string | null; lateDays?: number }) {
    const calc = calcContract({ price: o.price, downPayment: o.down, termMonths: o.months, markupBp: o.markupBp, period: o.period ?? "TERM", base: "REMAINDER", roundTo: 10000 });
    const start = addMonths(today, -o.startMonthsAgo);
    const firstDue = addMonths(start, 1);
    const sched = generateSchedule(calc.financed, o.months, firstDue, 10000);
    const c = await prisma.contract.create({
      data: {
        orgId: org.id, number: number++, clientId: o.client.id, managerId: o.managerId ?? o.client.managerId, investorId: o.investorId ?? null, tariffId: o.tariffId ?? null,
        markupPeriod: o.period ?? "TERM", markupBase: "REMAINDER", productName: o.product, purchasePrice: o.purchase, price: o.price, downPayment: o.down,
        markupBp: o.markupBp, markup: calc.markup, total: calc.total, termMonths: o.months, startDate: start, firstDueDate: firstDue,
        items: [{ name: o.product, quantity: 1, price: o.price }],
        schedule: { create: sched.map((s) => ({ index: s.index, dueDate: s.dueDate, amount: s.amount })) },
      },
    });
    // закупка товара
    await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: o.investorId ? card.id : cash.id, type: "PURCHASE", amount: -o.purchase, date: start, note: "Закупка: " + o.product + " (договор №" + c.number + ")", userId: owner.id, investorId: o.investorId ?? null } });
    if (o.down > 0) {
      const p = await prisma.payment.create({ data: { orgId: org.id, contractId: c.id, cashboxId: o.migrated ? null : cash.id, userId: cashier.id, kind: "DOWN_PAYMENT", amount: o.down, date: start } });
      if (!o.migrated) await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: cash.id, type: "PAYMENT", amount: o.down, date: start, paymentId: p.id, userId: cashier.id, note: "Первый взнос, договор №" + c.number } });
    }
    if (o.migrated) {
      const sum = sched.slice(0, o.paidCount).reduce((s, x) => s + x.amount, 0);
      if (sum > 0) await prisma.payment.create({ data: { orgId: org.id, contractId: c.id, kind: "MIGRATED", amount: sum, date: addDays(today, -1), note: "Оплачено до перехода в программу" } });
    } else {
      for (const s of sched.slice(0, o.paidCount)) {
        const box = s.index % 2 ? cash : card;
        const date = addDays(s.dueDate, o.lateDays && s.index === o.paidCount ? o.lateDays : 0);
        const p = await prisma.payment.create({ data: { orgId: org.id, contractId: c.id, cashboxId: box.id, userId: cashier.id, kind: "REGULAR", amount: s.amount, date } });
        await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: box.id, type: "PAYMENT", amount: s.amount, date, paymentId: p.id, userId: cashier.id, note: "Оплата по договору №" + c.number } });
      }
    }
    await recalcContract(prisma, c.id);
    return c;
  }

  const c1 = await contract({ client: clients[0], product: "Смартфон Galaxy A55 8/256", purchase: RUB(32000), price: RUB(38990), down: RUB(8000), months: 6, startMonthsAgo: 4, markupBp: 2400, tariffId: tStd.id, paidCount: 4 });
  const c2 = await contract({ client: clients[1], product: "Холодильник двухкамерный", purchase: RUB(45000), price: RUB(54900), down: RUB(11000), months: 10, startMonthsAgo: 5, markupBp: 3500, tariffId: tLong.id, paidCount: 2, lateDays: 6 });
  await contract({ client: clients[2], product: "Стиральная машина 7 кг", purchase: RUB(28000), price: RUB(34900), down: RUB(5000), months: 6, startMonthsAgo: 7, markupBp: 2400, tariffId: tStd.id, paidCount: 6 });
  await contract({ client: clients[3], product: "Ноутбук 15.6\" Ryzen 5", purchase: RUB(52000), price: RUB(62500), down: RUB(15000), months: 12, startMonthsAgo: 0, markupBp: 3500, tariffId: tLong.id, paidCount: 0 });
  const c5 = await contract({ client: clients[4], product: "Кондиционер инверторный", purchase: RUB(41000), price: RUB(49000), down: RUB(10000), months: 5, startMonthsAgo: 3, markupBp: 2400, tariffId: tStd.id, paidCount: 2, investorId: investor.id });
  await contract({ client: clients[5], product: "Телевизор 55\"", purchase: RUB(38000), price: RUB(45000), down: RUB(9000), months: 8, startMonthsAgo: 8, markupBp: 2500, period: "TERM", paidCount: 6, migrated: true });
  await prisma.organization.update({ where: { id: org.id }, data: { nextContractNumber: number } });

  // работа с должником
  await prisma.contactLog.createMany({
    data: [
      { orgId: org.id, contractId: c2.id, userId: manager.id, type: "CALL", text: "Дозвонились, задержали зарплату", createdAt: addDays(today, -3) },
      { orgId: org.id, contractId: c2.id, userId: manager.id, type: "PROMISE", text: "Обещала оплатить один платёж", promiseDate: addDays(today, 2), promiseAmount: RUB(5000), createdAt: addDays(today, -3) },
      { orgId: org.id, contractId: c5.id, userId: owner.id, type: "NOTE", text: "Платит всегда через карту" },
    ],
  });

  // расходы и зарплата
  for (let m = 1; m <= 3; m++) {
    await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: cash.id, type: "EXPENSE", amount: -RUB(15000), date: addMonths(today, -m), category: "Аренда", note: "Аренда точки", userId: owner.id } });
  }
  await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: card.id, type: "EXPENSE", amount: -RUB(3000), date: addDays(today, -10), category: "Реклама", note: "Таргет", userId: owner.id } });
  const lastMonth = addMonths(today, -1);
  const period = new Date(Date.UTC(lastMonth.getUTCFullYear(), lastMonth.getUTCMonth(), 1));
  await prisma.salaryAccrual.createMany({
    data: [
      { orgId: org.id, userId: manager.id, type: "SALARY", period, amount: RUB(45000), daysWorked: 22 },
      { orgId: org.id, userId: manager.id, type: "BONUS", period, amount: RUB(3000), note: "За возврат просрочки" },
      { orgId: org.id, userId: cashier.id, type: "SALARY", period, amount: RUB(35000), daysWorked: 22 },
    ],
  });

  // зарплата прошлого месяца выплачена из кассы
  for (const a of await prisma.salaryAccrual.findMany({ where: { orgId: org.id }, include: { user: true } })) {
    const tx = await prisma.cashTransaction.create({ data: { orgId: org.id, cashboxId: cash.id, type: "EXPENSE", category: "Зарплата", amount: -a.amount, date: addDays(period, 28), note: (a.type === "BONUS" ? "Премия: " : "Зарплата: ") + a.user.name, userId: owner.id } });
    await prisma.salaryAccrual.update({ where: { id: a.id }, data: { paidTxId: tx.id, paidAt: tx.date } });
  }

  // заявки
  const apps = [
    { source: "FORM" as const, status: "NEW" as const, fullName: "Абдуллаев Мурад", phone: "+79285550001", productName: "Смартфон Galaxy A55 8/256", price: RUB(38990), downPayment: RUB(8000), termMonths: 4, monthlyIncome: RUB(60000) },
    { source: "MANUAL" as const, status: "IN_REVIEW" as const, fullName: "Сулейманова Зайнаб", phone: "+79285550002", productName: "Стиральная машина 7 кг", price: RUB(34900), downPayment: RUB(3000), termMonths: 6, monthlyIncome: RUB(25000) },
    { source: "FORM" as const, status: "APPROVED" as const, fullName: "Рамазанов Ислам", phone: "+79285550003", productName: "Ноутбук 15.6\" Ryzen 5", price: RUB(62500), downPayment: RUB(20000), termMonths: 6, monthlyIncome: RUB(90000) },
  ];
  for (const a of apps) {
    const calc = calcContract({ price: a.price, downPayment: a.downPayment, termMonths: a.termMonths, markupBp: 2400, period: "TERM", base: "REMAINDER", roundTo: 10000 });
    const s = scoreApplication({ monthly: calc.monthly, monthlyIncome: a.monthlyIncome, downPayment: a.downPayment, price: a.price, blacklistHits: 0, guarantors: 0 });
    await prisma.application.create({
      data: {
        orgId: org.id, ...a, tariffId: tStd.id, markupBp: 400, markup: calc.markup, monthly: calc.monthly, score: s.score, scoreNotes: s.notes,
        items: [{ name: a.productName, quantity: 1, price: a.price }], guarantors: [],
        decidedAt: a.status === "APPROVED" ? addDays(today, -1) : null, approvalExpiresAt: a.status === "APPROVED" ? addDays(today, 6) : null,
      },
    });
  }

  await prisma.blacklistEntry.create({ data: { orgId: org.id, fullName: "Пример Неплательщик", phone: "+79280009999", passport: "8200000000", reason: "Не вернул товар и перестал выходить на связь", amountDue: RUB(27000), consent: true } });
  await prisma.auditLog.create({ data: { orgId: org.id, userId: owner.id, action: "org.seed", entity: "organization", entityId: org.id, details: { note: "Демо-данные" } } });

  console.log("Готово. Вход (пароль для всех: " + (process.env.SEED_PASSWORD ? "из SEED_PASSWORD" : DEMO_PASSWORD) + "):");
  console.log("  владелец + суперадмин: demo@goraschet.local");
  console.log("  менеджер:              manager@goraschet.local");
  console.log("  кассир:                kassir@goraschet.local");
  console.log("  кабинет клиента:       /c/" + clients[0].publicToken + "  (договор №" + c1.number + ")");
  console.log("  кабинет инвестора:     /i/" + investor.publicToken);
  console.log("  витрина:               /apply/demo");
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
