"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit, diffFields } from "@/lib/audit";
import { hashPassword, verifyPassword, currentSessionTokenHash } from "@/lib/auth";
import { str, opt, int, percent, bool } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { clampReminderDaysBefore, normalizeWhatsappProvider } from "@/lib/remindersPure";
import { assertSafeWebhookUrl } from "@/lib/ssrf";
import { isEvolutionConfigured } from "@/lib/evolutionApi";

export async function saveOrg(fd: FormData) {
  return act("/settings?tab=org", async (u) => {
    const roundTo = int(fd, "roundTo", 100);
    if (![1, 100, 1000, 10000, 100000].includes(roundTo)) throw new Error("Неверное округление");
    await prisma.organization.update({
      where: { id: u.orgId },
      data: {
        name: str(fd, "name"),
        phone: opt(fd, "phone") ? normalizePhone(opt(fd, "phone")) : null,
        email: opt(fd, "email"),
        contractPrefix: opt(fd, "contractPrefix") ?? "",
        roundTo,
        scoringMinIncomeRatio: Math.max(100, int(fd, "scoringRatio", 2) * 100),
      },
    });
    await audit(u, "settings.update", "organization", u.orgId, { section: "org" });
  }, { roles: ["OWNER"] });
}

export async function saveTariff(id: string | null, fd: FormData) {
  return act("/settings?tab=tariffs", async (u) => {
    const data = {
      name: str(fd, "name"),
      minMonths: int(fd, "minMonths"),
      maxMonths: int(fd, "maxMonths"),
      markupBp: percent(fd, "markup"),
      period: "TERM" as const,
      base: (opt(fd, "base") === "PRICE" ? "PRICE" : "REMAINDER") as "PRICE" | "REMAINDER",
      minDownBp: percent(fd, "minDown"),
      isDefault: bool(fd, "isDefault"),
      allowOverride: bool(fd, "allowOverride"),
      active: id ? bool(fd, "active") : true,
    };
    if (data.minMonths < 1 || data.maxMonths < data.minMonths) throw new Error("Неверный диапазон сроков");
    await prisma.$transaction(async (tx) => {
      if (data.isDefault) await tx.tariff.updateMany({ where: { orgId: u.orgId }, data: { isDefault: false } });
      if (id) {
        const before = await tx.tariff.findFirstOrThrow({ where: { id, orgId: u.orgId } });
        await tx.tariff.update({ where: { id }, data });
        const changes = diffFields(before, data, [
          "name",
          "minMonths",
          "maxMonths",
          "markupBp",
          "base",
          "minDownBp",
          "isDefault",
          "allowOverride",
          "active",
        ]);
        await audit(
          u,
          "tariff.update",
          "tariff",
          id,
          { name: data.name, ...(Object.keys(changes).length ? { changes } : {}) } as unknown as Parameters<typeof audit>[4],
          tx,
        );
      } else {
        const created = await tx.tariff.create({ data: { ...data, orgId: u.orgId } });
        await audit(u, "tariff.create", "tariff", created.id, data, tx);
      }
    });
  }, { roles: ["OWNER"], ok: "Тариф сохранён" });
}

export async function deleteTariff(id: string) {
  return act("/settings?tab=tariffs", async (u) => {
    const t = await prisma.tariff.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    const count = await prisma.tariff.count({ where: { orgId: u.orgId } });
    if (count <= 1) throw new Error("Нельзя удалить единственный тариф наценки");
    await prisma.tariff.delete({ where: { id: t.id } });
    await audit(u, "tariff.delete", "tariff", t.id, {
      name: t.name,
      minMonths: t.minMonths,
      maxMonths: t.maxMonths,
      markupBp: t.markupBp,
      base: t.base,
      minDownBp: t.minDownBp,
    });
  }, { roles: ["OWNER"], ok: "Тариф удалён" });
}

export async function saveReminders(fd: FormData) {
  return act("/settings?tab=reminders", async (u) => {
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

    const hasWaFields = fd.has("reminderWhatsappProvider") || fd.has("reminderWhatsappEnabled");
    const waEnabled = hasWaFields ? bool(fd, "reminderWhatsappEnabled") : u.org.reminderWhatsappEnabled;
    const tgEnabled = bool(fd, "enabled");
    const remindersEnabled = waEnabled || tgEnabled;

    let waData: Record<string, unknown> = {};
    let waTokenUpdated = false;
    if (hasWaFields) {
      const provider = normalizeWhatsappProvider(opt(fd, "reminderWhatsappProvider"));
      const rawUrl = opt(fd, "reminderWhatsappUrl");
      const clearWaToken = bool(fd, "clearWhatsappToken");
      const rawWaToken = opt(fd, "reminderWhatsappToken");

      if (waEnabled && provider === "NONE") {
        throw new Error("Выберите провайдера WhatsApp (Встроенный WhatsApp, Green-API или Webhook)");
      }
      if (provider === "EVOLUTION") {
        if (!isEvolutionConfigured()) {
          throw new Error("Встроенный WhatsApp-шлюз не настроен на сервере");
        }
      } else if (provider !== "NONE") {
        if (rawUrl) {
          await assertSafeWebhookUrl(rawUrl);
        } else if (waEnabled) {
          throw new Error("Укажите HTTPS-адрес WhatsApp-шлюза");
        }
      }

      let nextWaToken: string | null | undefined = undefined;
      if (clearWaToken) {
        nextWaToken = null;
      } else if (rawWaToken) {
        nextWaToken = rawWaToken;
      }
      waTokenUpdated = nextWaToken !== undefined;

      waData = {
        reminderWhatsappEnabled: waEnabled,
        reminderWhatsappProvider: provider,
        ...(provider === "EVOLUTION" ? { reminderWhatsappUrl: null } : { reminderWhatsappUrl: rawUrl ?? null }),
        ...(nextWaToken !== undefined ? { reminderWhatsappToken: nextWaToken } : {}),
      };
    }

    await prisma.organization.update({
      where: { id: u.orgId },
      data: {
        remindersEnabled,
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
        ...waData,
      },
    });
    await audit(u, "settings.update", "organization", u.orgId, {
      section: "reminders",
      waEnabled,
      tgEnabled,
      tokenUpdated: nextTelegramToken !== undefined,
      waTokenUpdated,
    });
  }, { roles: ["OWNER"], ok: "Настройки напоминаний сохранены" });
}


export async function saveWhatsappReminders(fd: FormData) {
  return act("/settings?tab=reminders#whatsapp", async (u) => {
    const enabled = bool(fd, "reminderWhatsappEnabled");
    const provider = normalizeWhatsappProvider(opt(fd, "reminderWhatsappProvider"));
    const rawUrl = opt(fd, "reminderWhatsappUrl");
    const clearToken = bool(fd, "clearWhatsappToken");
    const rawToken = opt(fd, "reminderWhatsappToken");

    if (enabled && provider === "NONE") {
      throw new Error("Выберите провайдера WhatsApp (Встроенный WhatsApp, Green-API или Webhook)");
    }
    if (provider === "EVOLUTION") {
      if (!isEvolutionConfigured()) {
        throw new Error("Встроенный WhatsApp-шлюз не настроен на сервере");
      }
    } else {
      if (rawUrl) {
        await assertSafeWebhookUrl(rawUrl);
      } else if (enabled) {
        throw new Error("Укажите HTTPS-адрес WhatsApp-шлюза");
      }
    }

    let nextToken: string | null | undefined = undefined;
    if (clearToken) {
      nextToken = null;
    } else if (rawToken) {
      nextToken = rawToken;
    }

    await prisma.organization.update({
      where: { id: u.orgId },
      data: {
        reminderWhatsappEnabled: enabled,
        reminderWhatsappProvider: provider,
        ...(provider === "EVOLUTION" ? { reminderWhatsappUrl: null } : { reminderWhatsappUrl: rawUrl ?? null }),
        ...(nextToken !== undefined ? { reminderWhatsappToken: nextToken } : {}),
      },
    });
    await audit(u, "settings.update", "organization", u.orgId, {
      section: "whatsapp_reminders",
      enabled,
      provider,
      tokenUpdated: nextToken !== undefined,
    });
  }, { roles: ["OWNER"], ok: "Настройки WhatsApp-напоминаний сохранены" });
}

export async function saveTemplate(fd: FormData) {
  return act("/settings?tab=tariffs#template", async (u) => {
    const reset = bool(fd, "reset");
    await prisma.organization.update({
      where: { id: u.orgId },
      data: { contractTemplate: reset ? null : opt(fd, "template") },
    });
    await audit(u, "settings.update", "organization", u.orgId, { section: "template", reset });
  }, { roles: ["OWNER"], ok: "Шаблон сохранён" });
}

export async function changeOwnPassword(fd: FormData) {
  return act("/settings?tab=security", async (u) => {
    const current = (fd.get("currentPassword") ?? "").toString();
    const next = (fd.get("newPassword") ?? "").toString();
    const confirm = (fd.get("confirmPassword") ?? "").toString();
    if (!current || !(await verifyPassword(current, u.passwordHash))) {
      throw new Error("Неверный текущий пароль");
    }
    if (next.length < 8) throw new Error("Новый пароль — не короче 8 символов");
    if (next !== confirm) throw new Error("Пароли не совпадают");
    const passwordHash = await hashPassword(next);
    await prisma.user.update({ where: { id: u.id }, data: { passwordHash } });
    // Выкидываем все остальные сессии пользователя, текущая остаётся активной
    const currentHash = await currentSessionTokenHash();
    await prisma.session.deleteMany({
      where: currentHash ? { userId: u.id, tokenHash: { not: currentHash } } : { userId: u.id },
    });
    await audit(u, "user.update", "user", u.id, { passwordChanged: true, otherSessionsRevoked: true });
  }, { roles: ["OWNER"], ok: "Пароль обновлён" });
}
