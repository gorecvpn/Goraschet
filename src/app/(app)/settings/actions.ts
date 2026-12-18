"use server";
import { createHash, randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { act, errorMessage } from "@/lib/action";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth";
import { assertRole, assertWritable } from "@/lib/access";
import { str, opt, int, percent, bool } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { newWebhookSecret, emitEvent } from "@/lib/webhooks";
import { getPlan } from "@/lib/plans";
import { redeemPromoForOrg } from "@/lib/promos";
import { assertNotBlacklisted } from "@/lib/antifraud";
import { revalidatePath } from "next/cache";
import { parseAndValidateRequisites } from "@/lib/requisitesPure";
import { generateNextInvoiceNumber, getBillingPlans } from "@/lib/billing";
import { addDays } from "@/lib/dates";
import { sendAdminTelegramAlert } from "@/lib/telegramAlerts";
import { clampReminderDaysBefore } from "@/lib/remindersPure";

export async function saveOrg(fd: FormData) {
  return act("/settings", async (u) => {
    const roundTo = int(fd, "roundTo", 100);
    if (![1, 100, 1000, 10000, 100000].includes(roundTo)) throw new Error("Неверное округление");
    await prisma.organization.update({ where: { id: u.orgId }, data: { name: str(fd, "name"), phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null, email: opt(fd, "email"), contractPrefix: opt(fd, "contractPrefix") ?? "", roundTo, scoringMinIncomeRatio: Math.max(100, int(fd, "scoringRatio", 2) * 100) } });
    await audit(u, "settings.update", "organization", u.orgId, { section: "org" });
  }, { roles: ["OWNER"] });
}

export async function saveRequisites(fd: FormData) {
  return act("/settings#requisites", async (u) => {
    const parsed = parseAndValidateRequisites({
      legalName: opt(fd, "legalName"),
      inn: opt(fd, "inn"),
      kpp: opt(fd, "kpp"),
      ogrn: opt(fd, "ogrn"),
      legalAddress: opt(fd, "legalAddress"),
      bankName: opt(fd, "bankName"),
      bik: opt(fd, "bik"),
      checkingAccount: opt(fd, "checkingAccount"),
      corrAccount: opt(fd, "corrAccount"),
      signerName: opt(fd, "signerName"),
      signerTitle: opt(fd, "signerTitle"),
      contractCity: opt(fd, "contractCity"),
    });
    if (!parsed.ok) throw new Error(parsed.error);
    if (parsed.data.inn) {
      await assertNotBlacklisted({ inn: parsed.data.inn }, "Сохранение реквизитов недоступно");
    }
    await prisma.organization.update({
      where: { id: u.orgId },
      data: parsed.data,
    });
    await audit(u, "settings.update", "organization", u.orgId, {
      section: "requisites",
      legalName: parsed.data.legalName,
      inn: parsed.data.inn,
    });
  }, { roles: ["OWNER"], ok: "Реквизиты ИП / ООО сохранены" });
}

export async function saveTariff(id: string | null, fd: FormData) {
  return act("/settings#tariffs", async (u) => {
    const data = {
      name: str(fd, "name"), minMonths: int(fd, "minMonths"), maxMonths: int(fd, "maxMonths"), markupBp: percent(fd, "markup"),
      period: (opt(fd, "period") === "MONTH" ? "MONTH" : "TERM") as "MONTH" | "TERM", base: (opt(fd, "base") === "PRICE" ? "PRICE" : "REMAINDER") as "PRICE" | "REMAINDER",
      minDownBp: percent(fd, "minDown"), isDefault: bool(fd, "isDefault"), allowOverride: bool(fd, "allowOverride"), active: id ? bool(fd, "active") : true,
    };
    if (data.minMonths < 1 || data.maxMonths < data.minMonths) throw new Error("Неверный диапазон сроков");
    await prisma.$transaction(async (tx) => {
      if (data.isDefault) await tx.tariff.updateMany({ where: { orgId: u.orgId }, data: { isDefault: false } });
      if (id) {
        await tx.tariff.findFirstOrThrow({ where: { id, orgId: u.orgId } });
        await tx.tariff.update({ where: { id }, data });
      } else await tx.tariff.create({ data: { ...data, orgId: u.orgId } });
    });
    await audit(u, "tariff.update", "tariff", id, data);
  }, { roles: ["OWNER"], ok: "Тариф сохранён" });
}

export async function saveReminders(fd: FormData) {
  return act("/settings#reminders", async (u) => {
    const from = int(fd, "hourFrom", u.org.reminderHourFrom);
    const to = int(fd, "hourTo", u.org.reminderHourTo);
    if (from < 8 || to > 22 || from >= to) throw new Error("Часы отправки: в пределах 8:00–22:00");

    const reminderDaysBefore = clampReminderDaysBefore(int(fd, "reminderDaysBefore", u.org.reminderDaysBefore));
    const reminderOnDueDay = bool(fd, "reminderOnDueDay");
    const clearTelegramToken = bool(fd, "clearTelegramToken");
    const rawNewToken = opt(fd, "reminderTelegramToken");

    let nextTelegramToken: string | null | undefined = undefined;
    if (clearTelegramToken) {
      nextTelegramToken = null;
    } else if (rawNewToken) {
      if (!/^\d{5,}:[A-Za-z0-9_-]{20,}$/.test(rawNewToken)) {
        throw new Error("Неверный формат токена Telegram-бота (ожидается 123456789:AA...)");
      }
      nextTelegramToken = rawNewToken;
    }

    await prisma.organization.update({
      where: { id: u.orgId },
      data: {
        remindersEnabled: bool(fd, "enabled"),
        reminderDaysBefore,
        reminderBeforeDays: reminderDaysBefore,
        reminderOnDueDay,
        ...(nextTelegramToken !== undefined ? { reminderTelegramToken: nextTelegramToken } : {}),
        reminderTemplateUpcoming: opt(fd, "reminderTemplateUpcoming"),
        reminderTemplateDueToday: opt(fd, "reminderTemplateDueToday"),
        reminderTemplateOverdue: opt(fd, "reminderTemplateOverdue"),
        overdueReminderEveryDays: Math.max(1, int(fd, "everyDays", u.org.overdueReminderEveryDays)),
        reminderHourFrom: from,
        reminderHourTo: to,
        templateBefore: opt(fd, "templateBefore") ?? u.org.templateBefore,
        templateDue: opt(fd, "templateDue") ?? u.org.templateDue,
        templateOverdue: opt(fd, "templateOverdue") ?? u.org.templateOverdue,
        requisites: (opt(fd, "requisites") ?? "").split(/\n-{3,}\n/).map((s) => s.trim()).filter(Boolean),
      },
    });
    await audit(u, "settings.update", "organization", u.orgId, {
      section: "reminders",
      tokenUpdated: nextTelegramToken !== undefined,
    });
  }, { roles: ["OWNER"], ok: "Настройки напоминаний сохранены" });
}

export async function saveTemplate(fd: FormData) {
  return act("/settings#template", async (u) => {
    const reset = bool(fd, "reset");
    await prisma.organization.update({ where: { id: u.orgId }, data: { contractTemplate: reset ? null : opt(fd, "template") } });
    await audit(u, "settings.update", "organization", u.orgId, { section: "template", reset });
  }, { roles: ["OWNER"], ok: "Шаблон сохранён" });
}

export type KeyState = { key?: string; error?: string } | null;

export async function createApiKey(_: KeyState, fd: FormData): Promise<KeyState> {
  try {
    const u = await requireUser();
    assertRole(u, ["OWNER"]);
    assertWritable(u);
    if (!getPlan(u.org.plan).api) throw new Error("API доступен на тарифе «Про» и выше");
    const scopes = ["applications:read", ...(bool(fd, "write") ? ["applications:write"] : [])];
    const days = int(fd, "days", 0);
    const ips = (opt(fd, "ips") ?? "").split(/[\s,]+/).filter(Boolean);
    const key = "gr_live_" + randomBytes(24).toString("base64url");
    const k = await prisma.apiKey.create({ data: { orgId: u.orgId, name: str(fd, "name"), prefix: key.slice(0, 12), keyHash: createHash("sha256").update(key).digest("hex"), scopes, allowedIps: ips, expiresAt: days > 0 ? new Date(Date.now() + days * 86400000) : null } });
    await audit(u, "settings.update", "apikey", k.id, { name: k.name, scopes });
    return { key };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function revokeApiKey(id: string) {
  return act("/settings#api", async (u) => {
    await prisma.apiKey.updateMany({ where: { id, orgId: u.orgId }, data: { revokedAt: new Date() } });
    await audit(u, "settings.update", "apikey", id, { revoked: true });
  }, { roles: ["OWNER"], ok: "Ключ отозван" });
}

export async function createWebhook(_: KeyState, fd: FormData): Promise<KeyState> {
  try {
    const u = await requireUser();
    assertRole(u, ["OWNER"]);
    assertWritable(u);
    const url = str(fd, "url");
    if (!/^https?:\/\//.test(url) || /@/.test(url.split("/")[2] ?? "")) throw new Error("Адрес должен начинаться с https:// и не содержать логин и пароль");
    const secret = newWebhookSecret();
    const w = await prisma.webhook.create({ data: { orgId: u.orgId, url, secret, basicUser: opt(fd, "basicUser"), basicPass: opt(fd, "basicPass") } });
    await audit(u, "settings.update", "webhook", w.id, { url });
    return { key: secret };
  } catch (e) {
    return { error: errorMessage(e) };
  }
}

export async function toggleWebhook(id: string) {
  return act("/settings#api", async (u) => {
    const w = await prisma.webhook.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    await prisma.webhook.update({ where: { id }, data: { active: !w.active } });
  }, { roles: ["OWNER"] });
}

export async function deleteWebhook(id: string) {
  return act("/settings#api", async (u) => {
    await prisma.webhook.deleteMany({ where: { id, orgId: u.orgId } });
  }, { roles: ["OWNER"], ok: "Удалено" });
}

export async function pingWebhooks() {
  return act("/settings#api", async (u) => {
    await emitEvent(u.orgId, "ping", { message: "Проверка связи" });
  }, { roles: ["OWNER"], ok: "Проверочное событие отправлено — смотрите журнал доставок" });
}

export async function redeemPromoCodeAction(fd: FormData) {
  return act(
    "/settings#subscription",
    async (u) => {
      const code = str(fd, "promoCode");
      const res = await redeemPromoForOrg(code, u.orgId);
      await audit(u, "promo.redeem", "promoCode", res.promoId, {
        code: res.code,
        partnerName: res.partnerName,
        bonusDays: res.bonusDays,
        discountRub: res.discountRub,
      });
    },
    { roles: ["OWNER"], ok: "Промокод успешно активирован" },
  );
}


export async function deleteTariff(id: string) {
  return act("/settings#tariffs", async (u) => {
    const t = await prisma.tariff.findFirst({
      where: { id, orgId: u.orgId },
      include: { _count: { select: { contracts: true } } },
    });
    if (!t) throw new Error("Тариф наценки не найден");
    if (t._count.contracts > 0) {
      throw new Error("Тариф используется в договорах (" + t._count.contracts + ") — отключите его вместо удаления");
    }
    await prisma.tariff.delete({ where: { id: t.id } });
    await audit(u, "tariff.delete", "tariff", t.id, { name: t.name });
    revalidatePath("/settings");
  }, { roles: ["OWNER"], ok: "Тариф наценки удалён" });
}

export async function requestSubscriptionInvoice(fd: FormData) {
  return act("/settings#subscription", async (u) => {
    const planCode = str(fd, "planCode").toLowerCase();
    const periodMonths = int(fd, "periodMonths", 1);
    if (![1, 3, 6, 12].includes(periodMonths)) {
      throw new Error("Выберите период оплаты: 1, 3, 6 или 12 месяцев");
    }
    const paymentMethod = opt(fd, "paymentMethod") ?? "Безналичный по счёту";
    const comment = opt(fd, "comment");

    const plans = await getBillingPlans({ includeInactive: false });
    const plan = plans.find((p) => p.code.toLowerCase() === planCode);
    if (!plan) throw new Error("Выбранный тариф недоступен");
    if (plan.priceMonthlyRub <= 0) {
      throw new Error("Для бесплатного тарифа счёт не требуется");
    }

    const amountRub =
      periodMonths === 12 && plan.priceYearlyRub > 0
        ? plan.priceYearlyRub
        : plan.priceMonthlyRub * periodMonths;

    const number = await generateNextInvoiceNumber();
    const inv = await prisma.subscriptionInvoice.create({
      data: {
        number,
        orgId: u.orgId,
        planCode: plan.code,
        amountRub,
        periodMonths,
        status: "PENDING",
        paymentMethod,
        dueAt: addDays(new Date(), 5),
        comment: comment
          ? "Запрос компании: " + comment
          : "Запрос на оплату тарифа из кабинета компании",
      },
    });

    await audit(u, "settings.invoice.request", "subscriptionInvoice", inv.id, {
      number: inv.number,
      planCode: plan.code,
      periodMonths,
      amountRub,
      paymentMethod,
    });

    // Уведомляем администратора в Telegram (если настроен)
    void sendAdminTelegramAlert("newInvoicePaid", {
      orgName: u.org.name,
      invoiceNumber: inv.number,
      planName: plan.name + " (" + periodMonths + " мес.)",
      amountRub,
      paymentMethod,
      note: "Новый запрос счёта из кабинета компании",
    }).catch(() => {});

    revalidatePath("/settings");
  }, { roles: ["OWNER"], readonly: true, ok: "Счёт сформирован — оплатите и дождитесь подтверждения администратором" });
}

export async function cancelOwnSubscriptionInvoice(invoiceId: string) {
  return act("/settings#subscription", async (u) => {
    const inv = await prisma.subscriptionInvoice.findFirst({
      where: { id: invoiceId, orgId: u.orgId },
    });
    if (!inv) throw new Error("Счёт не найден");
    if (inv.status !== "PENDING") {
      throw new Error("Отменить можно только неоплаченный счёт");
    }
    const nextComment = inv.comment
      ? inv.comment + " · Отменён компанией"
      : "Отменён компанией из настроек";
    await prisma.subscriptionInvoice.update({
      where: { id: inv.id },
      data: { status: "CANCELED", comment: nextComment },
    });
    await audit(u, "settings.invoice.cancel", "subscriptionInvoice", inv.id, {
      number: inv.number,
      amountRub: inv.amountRub,
    });
    revalidatePath("/settings");
  }, { roles: ["OWNER"], readonly: true, ok: "Заявка на счёт отменена" });
}
