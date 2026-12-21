"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { act, errorMessage, withParam } from "@/lib/action";
import { audit, diffFields } from "@/lib/audit";
import { str, opt, money, optMoney, percent, int, date, bool, optDate } from "@/lib/form";
import { calcContract, generateSchedule, overdueInfo, type MarkupPeriodT, type MarkupBaseT } from "@/lib/money";
import { autoFundContract } from "@/lib/funding";
import { assertRole, clientScope, contractScope, cashboxScope, canDelete, canSeeFinance, PAYMENT_ROLES } from "@/lib/access";
import { recalcContract } from "@/lib/contracts";
import { checkBlacklist } from "@/lib/blacklist";
import { addPayment, deletePayment, payoff, rescheduleItem, postponeSchedule, changePayDay, forgiveRest } from "@/lib/payments";
import { requireUser } from "@/lib/auth";
import { renderTemplate, waLink } from "@/lib/normalize";
import { formatRub } from "@/lib/money";
import { formatDate, todayDate } from "@/lib/dates";
import { normalizePhone } from "@/lib/normalize";

function guarantorsFrom(fd: FormData) {
  const out: { fullName: string; phone: string; relation: string | null; passport: string | null }[] = [];
  for (const i of [1, 2]) {
    const name = opt(fd, "g" + i + "_name");
    const phone = opt(fd, "g" + i + "_phone");
    if (name && phone) out.push({ fullName: name, phone: normalizePhone(phone), relation: opt(fd, "g" + i + "_relation"), passport: opt(fd, "g" + i + "_passport") });
  }
  return out;
}

export async function createContract(fd: FormData) {
  const back = "/contracts/new?" + new URLSearchParams({ clientId: opt(fd, "clientId") ?? "", applicationId: opt(fd, "applicationId") ?? "" }).toString();
  return act(back, (u) => createContractCore(u, fd), { roles: ["OWNER", "MANAGER"], ok: "Договор оформлен, график создан" });
}

/**
 * Оформление договора без redirect() внутри Server Action: возвращает адрес,
 * а клиент сам переходит (как PaymentSubmitForm). redirect() из action в
 * Next 15 + React 19 оставлял кнопку в «…» — договор создавался, но
 * навигация не завершалась.
 */
export async function createContractResultAction(
  fd: FormData,
): Promise<{ ok: true; redirect: string } | { ok: false; error: string }> {
  try {
    const u = await requireUser();
    assertRole(u, ["OWNER", "MANAGER"]);
    const dest = await createContractCore(u, fd);
    revalidatePath("/contracts");
    revalidatePath("/dashboard");
    revalidatePath(dest);
    return { ok: true, redirect: withParam(dest, "ok", "Договор оформлен, график создан") };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

async function createContractCore(u: Awaited<ReturnType<typeof requireUser>>, fd: FormData): Promise<string> {
  {
    const client = await prisma.client.findFirst({ where: { id: str(fd, "clientId"), ...clientScope(u) } });
    if (!client) throw new Error("Клиент не найден");
    if (u.org.blacklistEnabled && !bool(fd, "ackBlacklist")) {
      const hits = (await checkBlacklist(u.orgId, client.phone, client.passport)).filter((h) => !h.own);
      if (hits.length) throw new Error("Клиент в общем чёрном списке (" + hits.length + "). Отметьте «Понимаю риск», чтобы всё равно оформить договор.");
    }
    const price = money(fd, "price");
    const downPayment = money(fd, "downPayment");
    const termMonths = int(fd, "termMonths");
    const tariffId = opt(fd, "tariffId");
    const tariff = tariffId ? await prisma.tariff.findFirst({ where: { id: tariffId, orgId: u.orgId } }) : null;
    let markupBp = percent(fd, "markupPercent");
    const period: MarkupPeriodT = "TERM"; // наценка всегда за весь срок
    let base = (opt(fd, "base") ?? "REMAINDER") as MarkupBaseT;
    let markupOverride = optMoney(fd, "markupManual");
    if (tariff) {
      if (termMonths < tariff.minMonths || termMonths > tariff.maxMonths) throw new Error("Срок не подходит под тариф «" + tariff.name + "»");
      if (!tariff.allowOverride || (markupBp === tariff.markupBp && markupOverride == null)) {
        markupBp = tariff.markupBp; base = tariff.base;
        if (!tariff.allowOverride) markupOverride = null;
      }
    }
    const roundTo = int(fd, "roundTo", u.org.roundTo);
    const mode = opt(fd, "mode") === "EQUAL" ? "EQUAL" : "LAST";
    const rawInterval = parseInt(opt(fd, "intervalDays") ?? "", 10);
    const intervalDays = Number.isInteger(rawInterval) && rawInterval >= 1 && rawInterval <= 365 ? rawInterval : null;
    const calc = calcContract({ price, downPayment, termMonths, markupBp, period, base, markupOverride, roundTo, mode, intervalDays });
    const startDate = date(fd, "startDate");
    const firstDueDate = date(fd, "firstDueDate");
    if (firstDueDate < startDate) throw new Error("Первый платёж не может быть раньше даты договора");
    const schedule = generateSchedule(calc.financed, termMonths, firstDueDate, roundTo, intervalDays);
    if (mode === "EQUAL" || schedule.reduce((s, x) => s + x.amount, 0) !== calc.financed) {
      // суммы графика уже посчитаны calcContract — берём их
      calc.amounts.forEach((a, i) => (schedule[i].amount = a));
    }
    const purchasePrice = canSeeFinance(u) ? money(fd, "purchasePrice") : 0;
    const cashboxId = opt(fd, "cashboxId");
    if (downPayment > 0 && !cashboxId) throw new Error("Выберите кассу для первого взноса");
    if (cashboxId && !(await prisma.cashbox.findFirst({ where: { id: cashboxId, ...cashboxScope(u) } }))) throw new Error("Касса недоступна");
    const migrated = money(fd, "migratedPaid");
    if (migrated < 0 || migrated > calc.financed) throw new Error("Сумма «оплачено ранее» больше суммы рассрочки");
    const fundingChoice = canSeeFinance(u) ? opt(fd, "investorId") : null;
    // "pool" — распределить между инвесторами, "own" — свои деньги, иначе id конкретного инвестора
    const investorId = fundingChoice && fundingChoice !== "pool" && fundingChoice !== "own" ? fundingChoice : null;
    if (investorId && !(await prisma.investor.findFirst({ where: { id: investorId, orgId: u.orgId } }))) throw new Error("Инвестор недоступен");
    const formManagerId = opt(fd, "managerId");
    if (formManagerId && !(await prisma.user.findFirst({ where: { id: formManagerId, orgId: u.orgId } }))) throw new Error("Менеджер недоступен");
    const usePool = !investorId && fundingChoice !== "own" && (fundingChoice === "pool" || u.org.investorMode === "POOL");
    const supplierId = canSeeFinance(u) ? opt(fd, "supplierId") : null;
    if (supplierId) await prisma.supplier.findFirstOrThrow({ where: { id: supplierId, orgId: u.orgId } });
    const stageId = opt(fd, "stageId");
    if (stageId) await prisma.contractStage.findFirstOrThrow({ where: { id: stageId, orgId: u.orgId } });
    const purchaseFromCash = canSeeFinance(u) && bool(fd, "purchaseFromCash") && purchasePrice > 0;
    const purchaseCashboxId = opt(fd, "purchaseCashboxId") ?? cashboxId;
    if (purchaseCashboxId && purchaseCashboxId !== cashboxId && !(await prisma.cashbox.findFirst({ where: { id: purchaseCashboxId, orgId: u.orgId } }))) throw new Error("Касса для закупки недоступна");
    const applicationId = opt(fd, "applicationId");
    const items = (() => { try { return JSON.parse(opt(fd, "items") ?? "[]"); } catch { return []; } })();

    const contract = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.update({ where: { id: u.orgId }, data: { nextContractNumber: { increment: 1 } } });
      const number = org.nextContractNumber - 1;
      const c = await tx.contract.create({
        data: {
          orgId: u.orgId, number, clientId: client.id, managerId: formManagerId ?? (u.role === "OWNER" ? client.managerId ?? u.id : u.id),
          investorId, supplierId, stageId, intervalDays, tariffId: tariff?.id ?? null, markupPeriod: period, markupBase: base,
          productName: str(fd, "productName"), productDetails: opt(fd, "productDetails"), items,
          purchasePrice, price, downPayment, markupBp, markup: calc.markup, total: calc.total, termMonths,
          startDate, firstDueDate, notes: opt(fd, "notes"), guarantors: guarantorsFrom(fd),
          schedule: { create: schedule.map((s) => ({ index: s.index, dueDate: s.dueDate, amount: s.amount })) },
        },
      });
      if (downPayment > 0) {
        const pay = await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, cashboxId, userId: u.id, kind: "DOWN_PAYMENT", amount: downPayment, date: startDate } });
        await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: cashboxId!, type: "PAYMENT", amount: downPayment, date: startDate, paymentId: pay.id, userId: u.id, note: "Первый взнос №" + number + " — " + client.fullName } });
      }
      if (migrated > 0) {
        await tx.payment.create({ data: { orgId: u.orgId, contractId: c.id, userId: u.id, kind: "MIGRATED", amount: migrated, date: startDate, note: "Оплачено до переноса в программу" } });
      }
      if (purchaseFromCash && purchaseCashboxId) {
        await tx.cashTransaction.create({ data: { orgId: u.orgId, cashboxId: purchaseCashboxId, type: "PURCHASE", amount: -purchasePrice, date: startDate, userId: u.id, note: "Закупка товара по договору №" + number, investorId, supplierId } });
      }
      await recalcContract(tx, c.id);
      if (usePool) await autoFundContract(tx, u.orgId, c.id);
      if (applicationId) {
        await tx.application.updateMany({ where: { id: applicationId, orgId: u.orgId }, data: { status: "CONTRACTED", contractId: c.id, decidedAt: new Date() } });
      }
      await audit(u, "contract.create", "contract", c.id, { number, client: client.fullName, total: calc.total }, tx);
      return c;
    });
    return "/contracts/" + contract.id;
  }
}

export async function updateContractInfo(id: string, fd: FormData) {
  return act("/contracts/" + id, async (u) => {
    const c = await prisma.contract.findFirstOrThrow({
      where: { id, ...contractScope(u) },
      include: { client: { select: { fullName: true } } },
    });
    const nextProductDetails = opt(fd, "productDetails");
    const nextNotes = opt(fd, "notes");
    const nextGuarantors = guarantorsFrom(fd);
    const data: Prisma.ContractUpdateInput = { productDetails: nextProductDetails, notes: nextNotes, guarantors: nextGuarantors };
    const afterSnap: Record<string, unknown> = {
      productDetails: nextProductDetails,
      notes: nextNotes,
      guarantors: nextGuarantors,
    };
    if (u.role === "OWNER") {
      const managerId = opt(fd, "managerId");
      const investorId = opt(fd, "investorId");
      if (managerId && !(await prisma.user.findFirst({ where: { id: managerId, orgId: u.orgId } }))) throw new Error("Менеджер недоступен");
      if (investorId && !(await prisma.investor.findFirst({ where: { id: investorId, orgId: u.orgId } }))) throw new Error("Инвестор недоступен");
      data.manager = managerId ? { connect: { id: managerId } } : { disconnect: true };
      data.investor = investorId ? { connect: { id: investorId } } : { disconnect: true };
      afterSnap.managerId = managerId;
      afterSnap.investorId = investorId;
      if (opt(fd, "purchasePrice") != null) {
        const nextPurchase = money(fd, "purchasePrice");
        data.purchasePrice = nextPurchase;
        afterSnap.purchasePrice = nextPurchase;
      }
      if (fd.has("supplierId")) {
        const supplierId = opt(fd, "supplierId");
        if (supplierId) await prisma.supplier.findFirstOrThrow({ where: { id: supplierId, orgId: u.orgId } });
        data.supplier = supplierId ? { connect: { id: supplierId } } : { disconnect: true };
        afterSnap.supplierId = supplierId;
      }
      if (investorId) await prisma.contractFunding.deleteMany({ where: { contractId: c.id } });
    }
    const changes = diffFields(
      {
        productDetails: c.productDetails,
        notes: c.notes,
        guarantors: c.guarantors,
        managerId: c.managerId,
        investorId: c.investorId,
        purchasePrice: c.purchasePrice,
        supplierId: c.supplierId,
      },
      afterSnap,
      ["productDetails", "notes", "guarantors", "managerId", "investorId", "purchasePrice", "supplierId"],
    );
    await prisma.contract.update({ where: { id: c.id }, data });
    await audit(u, "contract.update", "contract", c.id, {
      number: c.number,
      client: c.client.fullName,
      ...(Object.keys(changes).length ? { changes } : {}),
    } as Prisma.InputJsonValue);
  }, { roles: ["OWNER", "MANAGER"] });
}

export async function addPaymentAction(fd: FormData) {
  const contractId = str(fd, "contractId");
  const back = opt(fd, "back") ?? "/contracts/" + contractId;
  return act(back, async (u) => {
    const p = await addPayment(u, { contractId, amount: money(fd, "amount"), cashboxId: str(fd, "cashboxId"), date: date(fd, "date"), note: opt(fd, "note") });
    return opt(fd, "back") === "/payments/new" ? "/payments/new?done=" + p.id : "/contracts/" + contractId + "?receipt=" + p.id;
  }, { roles: PAYMENT_ROLES, ok: "Оплата принята" });
}

export async function addPaymentResultAction(
  fd: FormData,
): Promise<{ ok: true; redirect: string } | { ok: false; error: string }> {
  try {
    const u = await requireUser();
    assertRole(u, PAYMENT_ROLES);
    const contractId = str(fd, "contractId");
    const p = await addPayment(u, {
      contractId,
      amount: money(fd, "amount"),
      cashboxId: str(fd, "cashboxId"),
      date: date(fd, "date"),
      note: opt(fd, "note"),
    });
    const dest =
      opt(fd, "back") === "/payments/new"
        ? withParam("/payments/new?done=" + p.id, "ok", "Оплата принята")
        : withParam("/contracts/" + contractId + "?receipt=" + p.id, "ok", "Оплата принята");
    revalidatePath("/contracts/" + contractId);
    revalidatePath("/payments/new");
    revalidatePath("/payments");
    revalidatePath("/dashboard");
    return { ok: true, redirect: dest };
  } catch (e) {
    return { ok: false, error: errorMessage(e) };
  }
}

export async function deletePaymentAction(paymentId: string, contractId: string) {
  return act("/contracts/" + contractId, async (u) => {
    await deletePayment(u, paymentId);
  }, { ok: "Оплата удалена, график пересчитан" });
}

export async function payoffAction(contractId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    await payoff(u, { contractId, discount: money(fd, "discount"), cashboxId: opt(fd, "cashboxId"), date: date(fd, "date") });
  }, { roles: PAYMENT_ROLES, ok: "Договор закрыт досрочно" });
}

export async function moveDueAction(contractId: string, itemId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    await rescheduleItem(u, contractId, itemId, date(fd, "newDate"));
  }, { roles: ["OWNER", "MANAGER"], ok: "Дата платежа перенесена" });
}

export async function cancelContract(contractId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    if (!canDelete(u)) throw new Error("Нет права отменять договоры");
    const c = await prisma.contract.findFirstOrThrow({ where: { id: contractId, ...contractScope(u) } });
    if (c.status === "CANCELLED") throw new Error("Договор уже отменён");
    await prisma.contract.update({ where: { id: c.id }, data: { status: "CANCELLED", closedAt: new Date(), notes: [c.notes, "Отменён: " + (opt(fd, "reason") ?? "без причины")].filter(Boolean).join("\n") } });
    await audit(u, "contract.cancel", "contract", c.id, { number: c.number, reason: opt(fd, "reason") });
    const app = await prisma.application.findFirst({ where: { contractId: c.id } });
    if (app) {
      await prisma.application.update({ where: { id: app.id }, data: { status: "APPROVED", contractId: null, reasonCode: "contract_deleted" } });
    }
  }, { ok: "Договор отменён" });
}

export async function addContact(contractId: string, fd: FormData) {
  const rawBack = opt(fd, "back");
  const back = rawBack && (rawBack.startsWith("/clients/") || rawBack.startsWith("/debtors")) ? rawBack : "/contracts/" + contractId + "#work";
  return act(back, async (u) => {
    const c = await prisma.contract.findFirstOrThrow({ where: { id: contractId, ...contractScope(u) } });
    const type = (opt(fd, "type") ?? "NOTE") as "CALL" | "MESSAGE" | "VISIT" | "PROMISE" | "NOTE";
    const promiseDate = optDate(fd, "promiseDate");
    if (type === "PROMISE" && !promiseDate) throw new Error("Укажите дату обещанной оплаты");
    const log = await prisma.contactLog.create({ data: { orgId: u.orgId, contractId: c.id, userId: u.id, type, text: opt(fd, "text"), promiseDate, promiseAmount: optMoney(fd, "promiseAmount") } });
    await audit(u, "contact.create", "contract", c.id, { number: c.number, type, id: log.id });
  }, { ok: "Записано" });
}

/** Ручное напоминание: фиксируем в журнале и открываем WhatsApp со сформированным текстом. */
export async function remindNow(contractId: string) {
  const u = await requireUser();
  const c = await prisma.contract.findFirstOrThrow({ where: { id: contractId, ...contractScope(u) }, include: { client: true, schedule: true } });
  const today = todayDate();
  const info = overdueInfo(c.schedule, today);
  const vars = {
    client: c.client.fullName.split(" ").slice(1).join(" ") || c.client.fullName,
    contract: u.org.contractPrefix + c.number,
    amount: formatRub(info.nextDue?.amount ?? 0),
    date: info.nextDue ? formatDate(info.nextDue.dueDate) : "",
    overdue: formatRub(info.overdueAmount),
    company: u.org.name,
    requisites: u.org.requisites[u.org.requisitesIndex % Math.max(1, u.org.requisites.length)] ?? "",
  };
  const text = renderTemplate(info.overdueAmount > 0 ? u.org.templateOverdue : u.org.templateBefore, vars);
  const link = waLink(c.client.phone, text);
  await prisma.reminder.create({ data: { orgId: u.orgId, contractId: c.id, kind: "MANUAL", status: "LINK", phone: c.client.phone, text, link, forDate: today } });
  await audit(u, "reminder.send", "contract", c.id, { number: c.number, manual: true });
  redirect(link);
}

/** Распределить договор между инвесторами (пропорционально свободному капиталу) или убрать распределение. */
export async function fundContractAction(contractId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    const c = await prisma.contract.findFirstOrThrow({ where: { id: contractId, orgId: u.orgId } });
    if (opt(fd, "mode") === "clear") {
      await prisma.contractFunding.deleteMany({ where: { contractId: c.id } });
      await audit(u, "investor.funding", "contract", c.id, { number: c.number, cleared: true });
      return;
    }
    if (c.status === "CANCELLED") throw new Error("Договор отменён");
    if (c.investorId) throw new Error("В договоре выбран один инвестор — уберите его в деталях договора, чтобы распределить между всеми");
    const parts = await prisma.$transaction((tx) => autoFundContract(tx, u.orgId, c.id));
    if (!parts.length) throw new Error("У инвесторов нет свободного капитала — договор остаётся на деньгах компании");
    await audit(u, "investor.funding", "contract", c.id, { number: c.number, parts: parts.map((p) => ({ investor: p.investorId, amount: p.amount })) });
  }, { roles: ["OWNER"], ok: "Договор распределён между инвесторами" });
}

/** Перенос договора на другую стадию доски. */
export async function moveStageAction(contractId: string, fd: FormData) {
  const back = opt(fd, "back") ?? "/contracts/" + contractId;
  return act(back, async (u) => {
    const c = await prisma.contract.findFirstOrThrow({ where: { id: contractId, ...contractScope(u) } });
    const stageId = opt(fd, "stageId");
    const stage = stageId ? await prisma.contractStage.findFirstOrThrow({ where: { id: stageId, orgId: u.orgId } }) : null;
    await prisma.contract.update({ where: { id: c.id }, data: { stageId: stage?.id ?? null } });
    await audit(u, "contract.update", "contract", c.id, { number: c.number, stage: stage?.name ?? null });
  }, { roles: ["OWNER", "MANAGER"], ok: "Стадия изменена" });
}

const STAGE_COLORS = ["#0ea5e9", "#f59e0b", "#10b981", "#8b5cf6", "#ef4444", "#64748b"];

/** Стадии доски: добавить, переименовать, сдвинуть, удалить или создать набор по умолчанию. */
export async function stageAction(fd: FormData) {
  return act("/contracts?view=board", async (u) => {
    const op = str(fd, "op");
    const stages = await prisma.contractStage.findMany({ where: { orgId: u.orgId }, orderBy: { position: "asc" } });
    if (op === "seed") {
      if (stages.length) throw new Error("Стадии уже есть");
      const names = ["Новая сделка", "Проверка клиента", "Ждём товар", "Товар выдан"];
      await prisma.contractStage.createMany({ data: names.map((name, i) => ({ orgId: u.orgId, name, position: i, color: STAGE_COLORS[i] })) });
    } else if (op === "add") {
      await prisma.contractStage.create({ data: { orgId: u.orgId, name: str(fd, "name"), position: stages.length, color: STAGE_COLORS[stages.length % STAGE_COLORS.length] } });
    } else {
      const s = stages.find((x) => x.id === str(fd, "stageId"));
      if (!s) throw new Error("Стадия не найдена");
      if (op === "rename") await prisma.contractStage.update({ where: { id: s.id }, data: { name: str(fd, "name") } });
      else if (op === "delete") await prisma.contractStage.delete({ where: { id: s.id } });
      else if (op === "left" || op === "right") {
        const i = stages.indexOf(s), j = op === "left" ? i - 1 : i + 1;
        if (j >= 0 && j < stages.length) {
          const order = [...stages];
          [order[i], order[j]] = [order[j], order[i]];
          await prisma.$transaction(order.map((x, k) => prisma.contractStage.update({ where: { id: x.id }, data: { position: k } })));
        }
      }
    }
    await audit(u, "stage.update", "stage", null, { op });
  }, { roles: ["OWNER"], ok: "Стадии обновлены" });
}

/** Изменения графика: отсрочка всего остатка или новый день оплаты. Сумма договора не меняется. */
export async function scheduleChangeAction(contractId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    const op = str(fd, "op");
    if (op === "payday") await changePayDay(u, contractId, int(fd, "day"));
    else {
      const n = int(fd, "n");
      await postponeSchedule(u, contractId, opt(fd, "unit") === "days" ? { days: n } : { months: n });
    }
  }, { roles: ["OWNER", "MANAGER"], ok: "График изменён, сумма договора та же" });
}

export async function forgiveAction(contractId: string, fd: FormData) {
  return act("/contracts/" + contractId, async (u) => {
    await forgiveRest(u, contractId, date(fd, "date"), opt(fd, "reason"));
  }, { roles: ["OWNER"], ok: "Остаток прощён, договор закрыт" });
}
