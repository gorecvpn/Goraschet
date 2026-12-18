"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { randomBytes } from "crypto";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { createSession, destroySession, hashPassword, isEnvSuperAdmin, loginFailed, loginOk, loginThrottle, requireSuperAdmin, verifyPassword } from "@/lib/auth";
import { hashPin } from "@/lib/personAuth";
import { audit } from "@/lib/audit";
import { bool, opt, optDate, optMoney, percent, str } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { PLANS } from "@/lib/plans";
import { isValidPin } from "@/lib/p2p";
import type { ApplicationStatus, BillingModel, Role, SalesFeeBase, SubscriptionStatus } from "@prisma/client";

function safeBack(raw: string | null | undefined, fallback: string): string {
  const s = (raw ?? "").trim();
  return s.startsWith("/admin") && !s.startsWith("//") ? s : fallback;
}

function revalidateAdmin() {
  revalidatePath("/admin", "layout");
}

export async function updateSubscription(orgId: string, fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/companies");
  return act(back, async (u) => {
    const status = str(fd, "status") as SubscriptionStatus;
    if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
    const plan = str(fd, "plan");
    if (!(plan in PLANS)) throw new Error("Неверный тариф");
    const paidUntil = optDate(fd, "paidUntil");
    const trialEndsAt = optDate(fd, "trialEndsAt");
    const billingModel = (opt(fd, "billingModel") ?? "SUBSCRIPTION") as BillingModel;
    if (!["SUBSCRIPTION", "SALES_PERCENT", "HYBRID"].includes(billingModel)) throw new Error("Неверная модель биллинга");
    const salesFeeBps = percent(fd, "salesFeePercent");
    if (salesFeeBps < 0 || salesFeeBps > 5000) throw new Error("Комиссия с продаж — от 0 до 50%");
    const salesFeeBase = (opt(fd, "salesFeeBase") ?? "TOTAL_WITH_MARKUP") as SalesFeeBase;
    if (!["ITEM_PRICE", "TOTAL_WITH_MARKUP", "MARKUP_ONLY"].includes(salesFeeBase)) throw new Error("Неверная база комиссии");
    const exchangeEnabled = bool(fd, "exchangeEnabled");
    const exchangeVerified = bool(fd, "exchangeVerified");

    await prisma.organization.update({
      where: { id: orgId },
      data: {
        subscriptionStatus: status,
        plan,
        paidUntil,
        ...(trialEndsAt ? { trialEndsAt } : {}),
        billingModel,
        salesFeeBps,
        salesFeeBase,
        exchangeEnabled,
        exchangeVerified,
      },
    });
    await audit({ orgId, id: null }, "admin.org.update", "organization", orgId, {
      status,
      plan,
      billingModel,
      salesFeeBps,
      salesFeeBase,
      exchangeEnabled,
      exchangeVerified,
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: "Настройки компании обновлены" });
}

export async function toggleOrgStatus(orgId: string, nextStatus: "ACTIVE" | "BLOCKED", returnTo?: string) {
  await requireSuperAdmin();
  const back = safeBack(returnTo, "/admin/companies");
  return act(back, async (u) => {
    await prisma.organization.update({
      where: { id: orgId },
      data: { subscriptionStatus: nextStatus },
    });
    await audit({ orgId, id: null }, "admin.org.status", "organization", orgId, { nextStatus, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: nextStatus === "BLOCKED" ? "Компания заблокирована" : "Компания активирована" });
}

export async function adminUpdateStaffUser(userId: string, fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/users");
  return act(back, async (u) => {
    const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const role = (opt(fd, "role") ?? target.role) as Role;
    const active = bool(fd, "active");
    if (userId === u.id && !active) {
      throw new Error("Нельзя отключить собственный аккаунт");
    }
    const newPassword = opt(fd, "newPassword");
    const data: { role: Role; active: boolean; passwordHash?: string } = { role, active };
    if (newPassword) {
      if (newPassword.length < 6) throw new Error("Пароль — минимум 6 символов");
      data.passwordHash = await hashPassword(newPassword);
    }
    await prisma.user.update({ where: { id: userId }, data });
    if (!active) await prisma.session.deleteMany({ where: { userId } });
    await audit({ orgId: target.orgId, id: null }, "admin.staff.update", "user", userId, {
      role,
      active,
      passwordReset: Boolean(newPassword),
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: "Данные пользователя обновлены" });
}

export async function adminToggleSuperAdmin(userId: string, nextValue: boolean) {
  await requireSuperAdmin();
  return act("/admin/users", async (u) => {
    if (userId === u.id && !nextValue) {
      throw new Error("Нельзя снять права супер-админа с самого себя");
    }
    const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.user.update({
      where: { id: userId },
      data: { isSuperAdmin: nextValue },
    });
    await audit({ orgId: target.orgId, id: null }, "admin.user.superadmin", "user", userId, {
      isSuperAdmin: nextValue,
      email: target.email,
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: nextValue ? "Права супер-админа выданы" : "Права супер-админа сняты" });
}

export async function adminToggleUserActive(userId: string, nextActive: boolean) {
  await requireSuperAdmin();
  return act("/admin/users", async (u) => {
    if (userId === u.id && !nextActive) {
      throw new Error("Нельзя заблокировать собственный аккаунт");
    }
    const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    await prisma.user.update({ where: { id: userId }, data: { active: nextActive } });
    if (!nextActive) await prisma.session.deleteMany({ where: { userId } });
    await audit({ orgId: target.orgId, id: null }, "admin.user.active", "user", userId, {
      active: nextActive,
      email: target.email,
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: nextActive ? "Пользователь активирован" : "Пользователь отключён" });
}

export async function adminBlockPerson(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    const reason = opt(fd, "blockReason") || "Заблокирован администратором платформы";
    await prisma.$transaction([
      prisma.personAccount.update({
        where: { id: personId },
        data: { blockedAt: new Date(), blockReason: reason },
      }),
      prisma.personSession.deleteMany({ where: { personId } }),
    ]);
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.block", "personAccount", personId, { reason, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Пользователь заблокирован, сессии завершены" });
}

export async function adminUnblockPerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: { blockedAt: null, blockReason: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.unblock", "personAccount", personId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Пользователь разблокирован" });
}

export async function adminUnlockPersonPin(personId: string) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: { pinFailedAttempts: 0, pinLockedUntil: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.unlock_pin", "personAccount", personId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Блокировка PIN снята" });
}

export async function adminResetPersonPin(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    const tempPin = opt(fd, "tempPin");
    if (tempPin) {
      if (!isValidPin(tempPin)) throw new Error("Временный PIN должен состоять ровно из 6 цифр");
      const pinHash = await hashPin(tempPin);
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: { pinHash, pinFailedAttempts: 0, pinLockedUntil: null, mustResetPin: false },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await audit({ orgId: u.orgId, id: u.id }, "admin.person.set_pin", "personAccount", personId, { by: u.email });
    } else {
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: { mustResetPin: true, pinFailedAttempts: 0, pinLockedUntil: null },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await audit({ orgId: u.orgId, id: u.id }, "admin.person.force_reset_pin", "personAccount", personId, { by: u.email });
    }
    revalidateAdmin();
  }, { readonly: true, ok: "PIN-код сброшен" });
}

export async function adminEditPerson(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    await prisma.personAccount.update({
      where: { id: personId },
      data: {
        fullName: opt(fd, "fullName"),
        city: opt(fd, "city"),
        adminNote: opt(fd, "adminNote"),
      },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.edit", "personAccount", personId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Профиль физлица обновлён" });
}

export async function adminVerifyPerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    const sides = await prisma.personPassportPhoto.findMany({ where: { personId }, select: { side: true } });
    const has = new Set(sides.map((s) => s.side));
    if (!has.has("MAIN") || !has.has("REGISTRATION")) {
      throw new Error("Для верификации нужны оба фото паспорта: главная страница и прописка");
    }
    await prisma.personAccount.update({
      where: { id: personId },
      data: { verificationStatus: "VERIFIED", verifiedAt: new Date(), verificationNote: null },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.verify", "personAccount", personId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Физлицо верифицировано" });
}

export async function adminRejectPersonVerification(personId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    const note = opt(fd, "verificationNote")?.slice(0, 300) ?? null;
    await prisma.personAccount.update({
      where: { id: personId },
      data: { verificationStatus: "REJECTED", verifiedAt: null, verificationNote: note },
    });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.reject_verification", "personAccount", personId, { reason: note, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Верификация отклонена" });
}

export async function adminDeletePerson(personId: string) {
  await requireSuperAdmin();
  return act("/admin/people", async (u) => {
    const dealCount = await prisma.p2pDeal.count({
      where: { OR: [{ buyerId: personId }, { sellerId: personId }] },
    });
    if (dealCount > 0) {
      throw new Error("Нельзя удалить пользователя со сделками (" + dealCount + "). Используйте блокировку.");
    }
    await prisma.personAccount.delete({ where: { id: personId } });
    await audit({ orgId: u.orgId, id: u.id }, "admin.person.delete", "personAccount", personId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Пользователь удалён" });
}

export async function adminCancelP2pDeal(dealId: string, fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/deals", async (u) => {
    const deal = await prisma.p2pDeal.findUnique({ where: { id: dealId } });
    if (!deal) throw new Error("Сделка не найдена");
    if (deal.status === "COMPLETED") throw new Error("Завершённую сделку с созданным договором нельзя отменить из админки");
    const reason = opt(fd, "reason") || "Отменено администратором платформы";
    await prisma.$transaction([
      prisma.p2pDeal.update({
        where: { id: dealId },
        data: { status: "CANCELLED", cancelledBy: "ADMIN", cancelReason: reason },
      }),
      prisma.p2pOffer.updateMany({
        where: { dealId, status: { in: ["PENDING", "ACCEPTED"] } },
        data: { status: "CLOSED" },
      }),
    ]);
    await audit({ orgId: u.orgId, id: u.id }, "admin.p2p.cancel", "p2pDeal", dealId, { code: deal.code, reason, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Сделка отменена" });
}

export async function adminUpdateFeeStatus(feeId: string, nextStatus: "PAID" | "WAIVED", returnTo?: string) {
  await requireSuperAdmin();
  const back = safeBack(returnTo, "/admin/revenue");
  return act(back, async (u) => {
    const fee = await prisma.platformFeeAccrual.update({
      where: { id: feeId },
      data: { status: nextStatus, paidAt: nextStatus === "PAID" ? new Date() : null },
    });
    await audit({ orgId: fee.orgId, id: null }, "admin.fee." + nextStatus.toLowerCase(), "platformFeeAccrual", feeId, {
      feeAmount: fee.feeAmount,
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: nextStatus === "PAID" ? "Комиссия отмечена оплаченной" : "Комиссия списана" });
}

export async function adminDeleteBlacklistEntry(entryId: string) {
  await requireSuperAdmin();
  return act("/admin/system", async (u) => {
    const entry = await prisma.blacklistEntry.findUnique({ where: { id: entryId } });
    if (!entry) throw new Error("Запись чёрного списка не найдена");
    await prisma.blacklistEntry.delete({ where: { id: entryId } });
    await audit({ orgId: entry.orgId, id: null }, "blacklist.remove", "blacklistEntry", entryId, {
      fullName: entry.fullName,
      phone: entry.phone,
      by: u.email,
    });
    revalidateAdmin();
  }, { readonly: true, ok: "Запись удалена из чёрного списка" });
}

// ───────────────────────── Вход и выход панели супер-админа ─────────────────────────

export async function adminLoginAction(fd: FormData) {
  const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const password = (fd.get("password") ?? "").toString();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = "admin|" + email + "|" + ip;
  if (loginThrottle(key)) redirect("/admin/login?err=" + encodeURIComponent("Слишком много попыток. Попробуйте через 15 минут."));
  const user = email ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) {
    loginFailed(key);
    redirect("/admin/login?err=" + encodeURIComponent("Неверный e-mail или пароль"));
  }
  if (!(user.isSuperAdmin || isEnvSuperAdmin(user.email))) {
    loginFailed(key);
    redirect("/admin/login?err=" + encodeURIComponent("Доступ разрешён только супер-администраторам"));
  }
  loginOk(key);
  await createSession(user.id);
  await audit({ id: user.id, orgId: user.orgId }, "admin.login", "user", user.id, { ip });
  redirect("/admin");
}

export async function adminLogoutAction() {
  await destroySession();
  redirect("/admin/login");
}

// ───────────────────────── Компании ─────────────────────────

async function makeUniqueOrgCode(name: string, requested: string | null): Promise<string> {
  if (requested) {
    const code = requested.toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(code)) {
      throw new Error("Код компании: латиница, цифры и дефис, от 2 до 40 символов");
    }
    if (await prisma.organization.findUnique({ where: { code } })) throw new Error("Компания с кодом «" + code + "» уже есть");
    return code;
  }
  const translit: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ы: "y", э: "e", ю: "yu", я: "ya" };
  const base = name.toLowerCase().split("").map((ch) => translit[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "").slice(0, 12) || "shop";
  for (let i = 0; i < 10; i++) {
    const code = base + "-" + randomBytes(2).toString("hex");
    if (!(await prisma.organization.findUnique({ where: { code } }))) return code;
  }
  throw new Error("Не удалось подобрать код компании, укажите его вручную");
}

const ROLES: Role[] = ["OWNER", "MANAGER", "CASHIER", "COLLECTOR"];

function parseRole(raw: string | null, def: Role): Role {
  const r = (raw ?? def) as Role;
  if (!ROLES.includes(r)) throw new Error("Неверная роль");
  return r;
}

function checkEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Неверный e-mail");
  return email;
}

export async function adminCreateCompany(fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/companies", async (u) => {
    const name = str(fd, "companyName");
    const ownerName = str(fd, "ownerName");
    const email = checkEmail(str(fd, "email"));
    const password = (fd.get("password") ?? "").toString();
    if (password.length < 6) throw new Error("Пароль — минимум 6 символов");
    const phone = opt(fd, "phone");
    const plan = opt(fd, "plan") ?? "start";
    if (!(plan in PLANS)) throw new Error("Неверный тариф");
    const status = (opt(fd, "status") ?? "TRIAL") as SubscriptionStatus;
    if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
    const billingModel = (opt(fd, "billingModel") ?? "SUBSCRIPTION") as BillingModel;
    if (!["SUBSCRIPTION", "SALES_PERCENT", "HYBRID"].includes(billingModel)) throw new Error("Неверная модель биллинга");
    const salesFeeBps = percent(fd, "salesFeePercent");
    if (salesFeeBps < 0 || salesFeeBps > 5000) throw new Error("Комиссия с продаж — от 0 до 50%");
    const exchangeEnabled = bool(fd, "exchangeEnabled");
    const exchangeVerified = bool(fd, "exchangeVerified");
    if (await prisma.user.findUnique({ where: { email } })) throw new Error("Пользователь с таким e-mail уже есть");
    const code = await makeUniqueOrgCode(name, opt(fd, "slug"));
    const trialDays = parseInt(process.env.TRIAL_DAYS ?? "7", 10) || 7;
    const passwordHash = await hashPassword(password);
    const org = await prisma.$transaction(async (tx) => {
      const o = await tx.organization.create({
        data: {
          name,
          phone,
          email,
          code,
          plan,
          subscriptionStatus: status,
          billingModel,
          salesFeeBps,
          exchangeEnabled,
          exchangeVerified,
          trialEndsAt: new Date(Date.now() + trialDays * 86400000),
          cashboxes: { create: [{ name: "Наличные" }, { name: "Карта" }] },
          tariffs: {
            create: [
              { name: "До 6 месяцев", minMonths: 1, maxMonths: 6, markupBp: 2000, isDefault: true },
              { name: "7–12 месяцев", minMonths: 7, maxMonths: 12, markupBp: 3500 },
            ],
          },
          expenseCategories: { create: ["Аренда", "Зарплата", "Закупка товара", "Реклама", "Связь", "Прочее"].map((n) => ({ name: n })) },
        },
      });
      const owner = await tx.user.create({
        data: { orgId: o.id, name: ownerName, email, phone, passwordHash, role: "OWNER", canDelete: true, seeAllClients: true },
      });
      await tx.auditLog.create({
        data: { orgId: o.id, userId: null, action: "admin.org.create", entity: "organization", entityId: o.id, details: { name, code, owner: owner.email, plan, status, billingModel, by: u.email } },
      });
      return o;
    });
    revalidateAdmin();
    return "/admin/companies/" + org.id;
  }, { readonly: true, ok: "Компания и владелец созданы" });
}

export async function adminDeleteCompany(orgId: string) {
  const me = await requireSuperAdmin();
  return act("/admin/companies", async (u) => {
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, code: true } });
    if (!org) throw new Error("Компания не найдена");
    if (me.orgId === orgId) throw new Error("Нельзя удалить компанию, к которой привязан ваш собственный аккаунт");
    const supers = await prisma.user.count({ where: { orgId, isSuperAdmin: true } });
    if (supers > 0) throw new Error("В компании есть супер-администраторы — сначала снимите им права или перенесите аккаунты");
    // Журнал пишем в компанию администратора: записи удаляемой компании удалятся вместе с ней (каскад).
    await audit({ orgId: u.orgId, id: u.id }, "admin.org.delete", "organization", orgId, { name: org.name, code: org.code, by: u.email });
    await prisma.organization.delete({ where: { id: orgId } });
    revalidateAdmin();
  }, { readonly: true, ok: "Компания удалена вместе со всеми её данными" });
}

export async function adminUpdateCompanyInfo(orgId: string, fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/companies/" + orgId);
  return act(back, async (u) => {
    const name = str(fd, "companyName");
    const email = opt(fd, "email");
    const phone = opt(fd, "phone");
    const data: { name: string; email: string | null; phone: string | null; code?: string; blacklistEnabled: boolean; storefrontEnabled: boolean } = {
      name,
      email: email ? checkEmail(email) : null,
      phone,
      blacklistEnabled: bool(fd, "blacklistEnabled"),
      storefrontEnabled: bool(fd, "storefrontEnabled"),
    };
    const slug = opt(fd, "slug");
    if (slug) data.code = await (async () => {
      const code = slug.toLowerCase();
      const cur = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { code: true } });
      if (code === cur.code) return code;
      return makeUniqueOrgCode(name, code);
    })();
    await prisma.organization.update({ where: { id: orgId }, data });
    await audit({ orgId, id: null }, "admin.org.info", "organization", orgId, { ...data, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Данные компании сохранены" });
}

// ───────────────────────── Пользователи ─────────────────────────

export async function adminCreateUser(fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/users");
  return act(back, async (u) => {
    const orgId = str(fd, "orgId");
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
    if (!org) throw new Error("Компания не найдена");
    const name = str(fd, "name");
    const email = checkEmail(str(fd, "email"));
    const password = (fd.get("password") ?? "").toString();
    if (password.length < 6) throw new Error("Пароль — минимум 6 символов");
    const role = parseRole(opt(fd, "role"), "MANAGER");
    const isSuper = bool(fd, "isSuperAdmin");
    const phone = opt(fd, "phone");
    if (await prisma.user.findUnique({ where: { email } })) throw new Error("Пользователь с таким e-mail уже есть");
    const created = await prisma.user.create({
      data: {
        orgId,
        name,
        email,
        phone,
        passwordHash: await hashPassword(password),
        role,
        isSuperAdmin: isSuper,
        canDelete: role === "OWNER",
        seeAllClients: role === "OWNER",
      },
    });
    await audit({ orgId, id: null }, "admin.user.create", "user", created.id, { email, role, isSuperAdmin: isSuper, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Пользователь создан" });
}

export async function adminDeleteUser(userId: string, returnTo?: string) {
  await requireSuperAdmin();
  const back = safeBack(returnTo, "/admin/users");
  return act(back, async (u) => {
    if (userId === u.id) throw new Error("Нельзя удалить собственный аккаунт");
    const target = await prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw new Error("Пользователь не найден");
    if (target.role === "OWNER") {
      const owners = await prisma.user.count({ where: { orgId: target.orgId, role: "OWNER", active: true } });
      if (target.active && owners <= 1) throw new Error("Нельзя удалить единственного активного владельца компании");
    }
    await prisma.user.delete({ where: { id: userId } });
    await audit({ orgId: target.orgId, id: null }, "admin.user.delete", "user", userId, { email: target.email, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Пользователь удалён" });
}

// ───────────────────────── Договоры и заявки ─────────────────────────

export async function adminSetContractStatus(contractId: string, next: "CLOSED" | "CANCELLED" | "ACTIVE", fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/contracts");
  return act(back, async (u) => {
    const c = await prisma.contract.findUnique({ where: { id: contractId } });
    if (!c) throw new Error("Договор не найден");
    if (c.status === next) throw new Error("Договор уже в этом статусе");
    const reason = opt(fd, "reason");
    const label = next === "CLOSED" ? "Закрыт администратором платформы" : next === "CANCELLED" ? "Отменён администратором платформы" : "Возвращён в действующие администратором платформы";
    await prisma.contract.update({
      where: { id: contractId },
      data: {
        status: next,
        closedAt: next === "ACTIVE" ? null : new Date(),
        notes: [c.notes, label + (reason ? ": " + reason : "")].filter(Boolean).join("\n"),
      },
    });
    await audit({ orgId: c.orgId, id: null }, "admin.contract." + next.toLowerCase(), "contract", contractId, { number: c.number, from: c.status, reason, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: next === "CLOSED" ? "Договор закрыт" : next === "CANCELLED" ? "Договор отменён" : "Договор снова действующий" });
}

const APP_STATUSES: ApplicationStatus[] = ["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED", "REJECTED", "CANCELLED", "CONTRACTED"];

export async function adminSetApplicationStatus(appId: string, fd: FormData) {
  await requireSuperAdmin();
  const back = safeBack(opt(fd, "returnTo"), "/admin/contracts?view=applications");
  return act(back, async (u) => {
    const status = str(fd, "status") as ApplicationStatus;
    if (!APP_STATUSES.includes(status)) throw new Error("Неверный статус заявки");
    const a = await prisma.application.findUnique({ where: { id: appId } });
    if (!a) throw new Error("Заявка не найдена");
    if (status === "CONTRACTED" && !a.contractId) throw new Error("Статус «Оформлен договор» ставится только при наличии договора по заявке");
    await prisma.application.update({
      where: { id: appId },
      data: { status, decidedAt: ["APPROVED", "REJECTED", "CANCELLED"].includes(status) ? new Date() : a.decidedAt },
    });
    await audit({ orgId: a.orgId, id: null }, "admin.application.status", "application", appId, { from: a.status, to: status, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Статус заявки изменён" });
}

export async function adminDeleteApplication(appId: string, returnTo?: string) {
  await requireSuperAdmin();
  const back = safeBack(returnTo, "/admin/contracts?view=applications");
  return act(back, async (u) => {
    const a = await prisma.application.findUnique({ where: { id: appId } });
    if (!a) throw new Error("Заявка не найдена");
    await prisma.application.delete({ where: { id: appId } });
    await audit({ orgId: a.orgId, id: null }, "admin.application.delete", "application", appId, { fullName: a.fullName, status: a.status, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Заявка удалена" });
}

// ───────────────────────── База: обращения, API-ключи, вебхуки ─────────────────────────

export async function adminResolveMessage(messageId: string) {
  await requireSuperAdmin();
  return act("/admin/entities?tab=messages", async (u) => {
    const m = await prisma.clientMessage.update({ where: { id: messageId }, data: { readAt: new Date() } });
    await audit({ orgId: m.orgId, id: null }, "admin.message.resolve", "clientMessage", messageId, { by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Обращение отмечено решённым" });
}

export async function adminRevokeApiKey(keyId: string) {
  await requireSuperAdmin();
  return act("/admin/entities?tab=messages", async (u) => {
    const k = await prisma.apiKey.update({ where: { id: keyId }, data: { revokedAt: new Date() } });
    await audit({ orgId: k.orgId, id: null }, "admin.apikey.revoke", "apiKey", keyId, { name: k.name, prefix: k.prefix, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "API-ключ отозван" });
}

export async function adminDeleteApiKey(keyId: string) {
  await requireSuperAdmin();
  return act("/admin/entities?tab=messages", async (u) => {
    const k = await prisma.apiKey.findUnique({ where: { id: keyId } });
    if (!k) throw new Error("API-ключ не найден");
    await prisma.apiKey.delete({ where: { id: keyId } });
    await audit({ orgId: k.orgId, id: null }, "admin.apikey.delete", "apiKey", keyId, { name: k.name, prefix: k.prefix, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "API-ключ удалён" });
}

export async function adminToggleWebhook(webhookId: string, active: boolean) {
  await requireSuperAdmin();
  return act("/admin/entities?tab=messages", async (u) => {
    const w = await prisma.webhook.update({ where: { id: webhookId }, data: { active } });
    await audit({ orgId: w.orgId, id: null }, active ? "admin.webhook.enable" : "admin.webhook.disable", "webhook", webhookId, { url: w.url, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: active ? "Вебхук включён" : "Вебхук отключён" });
}

export async function adminDeleteWebhook(webhookId: string) {
  await requireSuperAdmin();
  return act("/admin/entities?tab=messages", async (u) => {
    const w = await prisma.webhook.findUnique({ where: { id: webhookId } });
    if (!w) throw new Error("Вебхук не найден");
    await prisma.webhook.delete({ where: { id: webhookId } });
    await audit({ orgId: w.orgId, id: null }, "admin.webhook.delete", "webhook", webhookId, { url: w.url, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Вебхук удалён" });
}

// ───────────────────────── Чёрный список ─────────────────────────

export async function adminAddBlacklistEntry(fd: FormData) {
  await requireSuperAdmin();
  return act("/admin/system", async (u) => {
    const orgId = str(fd, "orgId");
    const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
    if (!org) throw new Error("Выберите компанию, от имени которой вносится запись");
    const fullName = opt(fd, "fullName");
    const phoneRaw = opt(fd, "phone");
    const phone = phoneRaw ? normalizePhone(phoneRaw) || phoneRaw : null;
    const passport = opt(fd, "passport");
    const reason = str(fd, "reason");
    if (!fullName && !phone && !passport) throw new Error("Укажите ФИО, телефон или паспорт");
    const amount = optMoney(fd, "amountDue");
    const entry = await prisma.blacklistEntry.create({
      data: { orgId, fullName, phone, passport, reason, amountDue: amount && amount > 0 ? amount : null, consent: bool(fd, "consent") },
    });
    await audit({ orgId, id: null }, "admin.blacklist.add", "blacklistEntry", entry.id, { fullName, phone, by: u.email });
    revalidateAdmin();
  }, { readonly: true, ok: "Запись добавлена в чёрный список" });
}
