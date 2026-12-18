"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { randomBytes } from "crypto";
import type { ApplicationStatus, BillingModel, P2pDealStatus, PlatformAdmin, Prisma, Role, SalesFeeBase, SubscriptionStatus } from "@prisma/client";
import { prisma } from "@/lib/db";
import { adminAct } from "@/lib/action";
import {
  clearAdminSession,
  createAdminSession,
  getCurrentAdminSession,
  getLockoutRemainingMinutes,
  hashPassword,
  isEmailAllowedForInitialSetup,
  recordAdminFailure,
  resetAdminLockoutAndLogin,
  verifyPassword,
} from "@/lib/adminAuth";
import { generateTotpSecret, verifyTotpCode } from "@/lib/totp";
import { hashPin } from "@/lib/personAuth";
import { audit } from "@/lib/audit";
import { bool, int, money, opt, optDate, optMoney, percent, str } from "@/lib/form";
import { normalizePhone } from "@/lib/normalize";
import { PLANS } from "@/lib/plans";
import {
  computeNewSubscriptionEnd,
  ensureDefaultBillingPlans,
  generateNextInvoiceNumber,
  normalizePlanCode,
} from "@/lib/billing";
import { addDays, todayDate } from "@/lib/dates";
import { formatRub, overdueInfo } from "@/lib/money";
import { recalcContract } from "@/lib/contracts";
import { isValidPin, P2P_DEAL_STATUS_LABEL } from "@/lib/p2p";
import {
  isAnnouncementAudience,
  isAnnouncementLevel,
  parseMoscowDateTimeLocal,
  sanitizeAnnouncementLink,
} from "@/lib/announcementsPure";
import { assertNotBlacklisted, isAntifraudType, normalizeByType, validateBlacklistValue, type AntifraudType } from "@/lib/antifraud";
import { parseAndValidateRequisites } from "@/lib/requisitesPure";
import { saveTelegramAlertsConfig, sendAdminTelegramAlert, sendTestTelegramAlert } from "@/lib/telegramAlerts";
import { applyPromoCalculation, normalizePromoCode, validatePromoCreateInput, validatePromoForUse } from "@/lib/promos";
import { saveFeatureFlags } from "@/lib/featureFlags";
import { requireAdminPermission } from "@/lib/adminAuth";
import { isValidAdminRole, normalizeAdminRole } from "@/lib/adminRbac";
import { DISPUTE_OPENED_BY_OPTIONS } from "@/lib/disputes";
import {
  IMPERSONATION_HANDOFF_TTL_MS,
  buildImpersonationEnterUrl,
  signImpersonationToken,
} from "@/lib/impersonation";

async function assertValidPlanCode(code: string): Promise<string> {
  const normalized = code.trim().toLowerCase();
  if (!normalized) throw new Error("Неверный тариф");
  if (normalized in PLANS) return normalized;
  const dbPlan = await prisma.billingPlan.findUnique({ where: { code: normalized }, select: { code: true } });
  if (!dbPlan) throw new Error("Неверный тариф");
  return dbPlan.code;
}

function safeBack(raw: string | null | undefined, fallback: string): string {
  const s = (raw ?? "").trim();
  return s.startsWith("/admin") && !s.startsWith("//") ? s : fallback;
}

function revalidateAdmin() {
  revalidatePath("/admin", "layout");
}

function checkEmail(raw: string): string {
  const email = raw.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Неверный e-mail");
  return email;
}

/**
 * Записывает действие PlatformAdmin в AuditLog с userId = null (без FK на User),
 * сохраняя adminId и adminEmail внутри details.
 */
async function auditAdmin(
  admin: Pick<PlatformAdmin, "id" | "email">,
  orgId: string | null,
  action: string,
  entity: string,
  entityId?: string | null,
  details?: Record<string, unknown>,
  excludeOrgId?: string,
) {
  let targetOrgId = orgId;
  if (!targetOrgId) {
    const fallbackOrg = await prisma.organization.findFirst({
      where: excludeOrgId ? { id: { not: excludeOrgId } } : undefined,
      select: { id: true },
      orderBy: { createdAt: "asc" },
    });
    targetOrgId = fallbackOrg?.id ?? null;
  }
  if (!targetOrgId) return;
  const payload = {
    ...(details ?? {}),
    adminId: admin.id,
    adminEmail: admin.email,
    by: admin.email,
  } as Prisma.InputJsonValue;
  await audit({ orgId: targetOrgId, id: null }, action, entity, entityId ?? null, payload);
}

async function getClientMeta() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip")?.trim() ?? "local";
  const userAgent = h.get("user-agent") ?? null;
  return { ip, userAgent };
}

// ───────────────────────── Первичная настройка, вход и выход ─────────────────────────

export async function adminInitialSetupAction(fd: FormData) {
  const name = (fd.get("name") ?? "").toString().trim();
  const emailRaw = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const password = (fd.get("password") ?? "").toString();
  const confirmPassword = (fd.get("confirmPassword") ?? "").toString();

  if (!name || name.length < 2) {
    redirect("/admin/login?err=" + encodeURIComponent("Укажите имя администратора (минимум 2 символа)"));
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailRaw)) {
    redirect("/admin/login?err=" + encodeURIComponent("Укажите корректный e-mail"));
  }
  if (!isEmailAllowedForInitialSetup(emailRaw)) {
    redirect("/admin/login?err=" + encodeURIComponent("Этот e-mail не разрешён для первичной настройки администратора"));
  }
  if (password.length < 10) {
    redirect("/admin/login?err=" + encodeURIComponent("Пароль супер-админа должен быть не короче 10 символов"));
  }
  if (password !== confirmPassword) {
    redirect("/admin/login?err=" + encodeURIComponent("Пароли не совпадают"));
  }

  const passwordHash = await hashPassword(password);
  const created = await prisma.$transaction(async (tx) => {
    const count = await tx.platformAdmin.count();
    if (count > 0) return null;
    return tx.platformAdmin.create({
      data: {
        email: emailRaw,
        name,
        passwordHash,
        active: true,
        lastLoginAt: new Date(),
      },
    });
  });

  if (!created) {
    redirect("/admin/login?err=" + encodeURIComponent("Супер-администратор уже настроен — войдите по паролю"));
  }

  const meta = await getClientMeta();
  await createAdminSession(created.id, meta);
  await auditAdmin(created, null, "admin.setup", "platformAdmin", created.id, { ip: meta.ip });
  redirect("/admin?ok=" + encodeURIComponent("Супер-администратор создан. Рекомендуем сразу включить 2FA в разделе «Система и аудит»."));
}

export async function adminLoginAction(fd: FormData) {
  const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const password = (fd.get("password") ?? "").toString();
  const totpCode = (fd.get("totpCode") ?? "").toString().trim();

  if (!email || !password) {
    redirect("/admin/login?err=" + encodeURIComponent("Укажите e-mail и пароль"));
  }

  const admin = await prisma.platformAdmin.findUnique({ where: { email } });
  if (!admin || !admin.active) {
    redirect("/admin/login?err=" + encodeURIComponent("Неверный e-mail или пароль"));
  }

  const lockedMinutes = getLockoutRemainingMinutes(admin.lockedUntil);
  if (lockedMinutes > 0) {
    redirect(
      "/admin/login?err=" +
        encodeURIComponent("Слишком много неудачных попыток. Вход заблокирован ещё на " + lockedMinutes + " мин."),
    );
  }

  const passwordOk = await verifyPassword(password, admin.passwordHash);
  if (!passwordOk) {
    const { lockedUntil } = await recordAdminFailure(admin.id);
    const lockMin = getLockoutRemainingMinutes(lockedUntil);
    if (lockMin > 0) {
      redirect(
        "/admin/login?err=" +
          encodeURIComponent("Превышено число попыток. Вход заблокирован на " + lockMin + " мин."),
      );
    }
    redirect("/admin/login?err=" + encodeURIComponent("Неверный e-mail или пароль"));
  }

  if (admin.totpEnabled && admin.totpSecret) {
    if (!totpCode) {
      redirect("/admin/login?step=2fa&email=" + encodeURIComponent(admin.email));
    }
    const totpOk = verifyTotpCode(admin.totpSecret, totpCode);
    if (!totpOk) {
      const { lockedUntil } = await recordAdminFailure(admin.id);
      const lockMin = getLockoutRemainingMinutes(lockedUntil);
      if (lockMin > 0) {
        redirect(
          "/admin/login?err=" +
            encodeURIComponent("Превышено число попыток. Вход заблокирован на " + lockMin + " мин."),
        );
      }
      redirect(
        "/admin/login?step=2fa&email=" +
          encodeURIComponent(admin.email) +
          "&err=" +
          encodeURIComponent("Неверный 6-значный код 2FA"),
      );
    }
  }

  const meta = await getClientMeta();
  await resetAdminLockoutAndLogin(admin.id);
  await createAdminSession(admin.id, meta);
  await auditAdmin(admin, null, "admin.login", "platformAdmin", admin.id, { ip: meta.ip, totp: admin.totpEnabled });
  redirect("/admin");
}

export async function adminLogoutAction() {
  await clearAdminSession();
  redirect("/admin/login");
}

// ───────────────────────── Безопасность, 2FA и сессии PlatformAdmin ─────────────────────────

export async function adminStartTotpSetup() {
  return adminAct(
    "/admin/system#security",
    async (admin) => {
      if (admin.totpEnabled) throw new Error("2FA уже включена");
      const secret = generateTotpSecret();
      await prisma.platformAdmin.update({
        where: { id: admin.id },
        data: { totpSecret: secret, totpEnabled: false },
      });
      revalidateAdmin();
    },
    { ok: "Секрет 2FA создан — отсканируйте QR-код в Google Authenticator и введите код" },
  );
}

export async function adminCancelTotpSetup() {
  return adminAct(
    "/admin/system#security",
    async (admin) => {
      if (admin.totpEnabled) throw new Error("2FA уже активна");
      await prisma.platformAdmin.update({
        where: { id: admin.id },
        data: { totpSecret: null },
      });
      revalidateAdmin();
    },
    { ok: "Настройка 2FA отменена" },
  );
}

export async function adminEnableTotp(fd: FormData) {
  return adminAct(
    "/admin/system#security",
    async (admin) => {
      if (admin.totpEnabled) throw new Error("2FA уже включена");
      if (!admin.totpSecret) throw new Error("Сначала нажмите «Настроить 2FA»");
      const code = str(fd, "totpCode");
      if (!verifyTotpCode(admin.totpSecret, code)) {
        throw new Error("Неверный 6-значный код из Google Authenticator");
      }
      await prisma.platformAdmin.update({
        where: { id: admin.id },
        data: { totpEnabled: true },
      });
      await auditAdmin(admin, null, "admin.totp.enable", "platformAdmin", admin.id);
      revalidateAdmin();
    },
    { ok: "2FA (Google Authenticator) успешно включена" },
  );
}

export async function adminDisableTotp(fd: FormData) {
  return adminAct(
    "/admin/system#security",
    async (admin) => {
      if (!admin.totpEnabled || !admin.totpSecret) throw new Error("2FA не включена");
      const password = (fd.get("password") ?? "").toString();
      const code = str(fd, "totpCode");
      if (!(await verifyPassword(password, admin.passwordHash))) {
        throw new Error("Неверный текущий пароль");
      }
      if (!verifyTotpCode(admin.totpSecret, code)) {
        throw new Error("Неверный 6-значный код 2FA");
      }
      await prisma.platformAdmin.update({
        where: { id: admin.id },
        data: { totpEnabled: false, totpSecret: null },
      });
      await auditAdmin(admin, null, "admin.totp.disable", "platformAdmin", admin.id);
      revalidateAdmin();
    },
    { ok: "2FA отключена" },
  );
}

export async function adminRevokeOtherSessions() {
  return adminAct(
    "/admin/system#security",
    async (admin) => {
      const current = await getCurrentAdminSession();
      if (!current) throw new Error("Сессия не найдена");
      const res = await prisma.adminSession.deleteMany({
        where: { adminId: admin.id, id: { not: current.sessionId } },
      });
      await auditAdmin(admin, null, "admin.sessions.revoke", "platformAdmin", admin.id, { revoked: res.count });
      revalidateAdmin();
    },
    { ok: "Все другие сессии завершены" },
  );
}

// ───────────────────────── Управление PlatformAdmin ─────────────────────────

export async function adminCreatePlatformAdmin(fd: FormData) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      const name = str(fd, "name");
      const email = checkEmail(str(fd, "email"));
      const password = (fd.get("password") ?? "").toString();
      const rawRole = opt(fd, "role") ?? "SUPPORT";
      if (!isValidAdminRole(rawRole)) throw new Error("Неверная роль администратора");
      if (password.length < 10) throw new Error("Пароль администратора платформы — минимум 10 символов");
      if (await prisma.platformAdmin.findUnique({ where: { email } })) {
        throw new Error("Администратор с таким e-mail уже существует");
      }
      const created = await prisma.platformAdmin.create({
        data: {
          name,
          email,
          role: rawRole,
          passwordHash: await hashPassword(password),
          active: true,
        },
      });
      await auditAdmin(admin, null, "admin.platform_admin.create", "platformAdmin", created.id, {
        email,
        name,
        role: rawRole,
      });
      revalidateAdmin();
    },
    { ok: "Администратор платформы создан", permission: "users.manage" },
  );
}

export async function adminUpdatePlatformAdmin(targetId: string, fd: FormData) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      const target = await prisma.platformAdmin.findUniqueOrThrow({ where: { id: targetId } });
      const name = str(fd, "name");
      const active = bool(fd, "active");
      const newPassword = opt(fd, "newPassword");
      const rawRole = opt(fd, "role") ?? target.role;
      if (!isValidAdminRole(rawRole)) throw new Error("Неверная роль администратора");
      const targetRole = normalizeAdminRole(target.role);

      if (targetId === admin.id && !active) {
        throw new Error("Нельзя отключить собственный аккаунт администратора");
      }
      if (targetId === admin.id && rawRole !== "SUPERADMIN") {
        throw new Error("Нельзя понизить роль собственного аккаунта супер-админа");
      }
      const losingSuperadmin = target.active && targetRole === "SUPERADMIN" && (!active || rawRole !== "SUPERADMIN");
      if (losingSuperadmin) {
        const superCount = await prisma.platformAdmin.count({ where: { active: true, role: "SUPERADMIN" } });
        if (superCount <= 1) {
          throw new Error("Нельзя отключить или понизить последнего активного супер-админа");
        }
      }
      const data: { name: string; active: boolean; role: string; passwordHash?: string } = {
        name,
        active,
        role: rawRole,
      };
      if (newPassword) {
        if (newPassword.length < 10) throw new Error("Пароль администратора — минимум 10 символов");
        data.passwordHash = await hashPassword(newPassword);
      }
      await prisma.platformAdmin.update({ where: { id: targetId }, data });
      if (!active) await prisma.adminSession.deleteMany({ where: { adminId: targetId } });
      await auditAdmin(admin, null, "admin.platform_admin.update", "platformAdmin", targetId, {
        email: target.email,
        active,
        role: rawRole,
        passwordReset: Boolean(newPassword),
      });
      revalidateAdmin();
    },
    { ok: "Данные администратора обновлены", permission: "users.manage" },
  );
}

export async function adminUnlockPlatformAdmin(targetId: string) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      const target = await prisma.platformAdmin.findUniqueOrThrow({ where: { id: targetId } });
      await prisma.platformAdmin.update({
        where: { id: targetId },
        data: { failedAttempts: 0, lockedUntil: null },
      });
      await auditAdmin(admin, null, "admin.platform_admin.unlock", "platformAdmin", targetId, { email: target.email });
      revalidateAdmin();
    },
    { ok: "Блокировка входа снята", permission: "users.manage" },
  );
}

export async function adminDeletePlatformAdmin(targetId: string) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      if (targetId === admin.id) throw new Error("Нельзя удалить собственный аккаунт администратора");
      const target = await prisma.platformAdmin.findUnique({ where: { id: targetId } });
      if (!target) throw new Error("Администратор не найден");
      if (target.active && normalizeAdminRole(target.role) === "SUPERADMIN") {
        const superCount = await prisma.platformAdmin.count({ where: { active: true, role: "SUPERADMIN" } });
        if (superCount <= 1) throw new Error("Нельзя удалить последнего активного супер-админа");
      }
      await prisma.platformAdmin.delete({ where: { id: targetId } });
      await auditAdmin(admin, null, "admin.platform_admin.delete", "platformAdmin", targetId, { email: target.email });
      revalidateAdmin();
    },
    { ok: "Администратор платформы удалён", permission: "users.manage" },
  );
}

// ───────────────────────── Компании и подписки ─────────────────────────

export async function updateSubscription(orgId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/companies");
  return adminAct(
    back,
    async (admin) => {
      const status = str(fd, "status") as SubscriptionStatus;
      if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
      const plan = str(fd, "plan");
      await assertValidPlanCode(plan);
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
      await auditAdmin(admin, orgId, "admin.org.update", "organization", orgId, {
        status,
        plan,
        billingModel,
        salesFeeBps,
        salesFeeBase,
        exchangeEnabled,
        exchangeVerified,
      });
      revalidateAdmin();
    },
    { ok: "Настройки компании обновлены" , permission: "companies.write" },
  );
}

export async function toggleOrgStatus(orgId: string, nextStatus: "ACTIVE" | "BLOCKED", returnTo?: string) {
  const back = safeBack(returnTo, "/admin/companies");
  return adminAct(
    back,
    async (admin) => {
      await prisma.organization.update({
        where: { id: orgId },
        data: { subscriptionStatus: nextStatus },
      });
      await auditAdmin(admin, orgId, "admin.org.status", "organization", orgId, { nextStatus });
      revalidateAdmin();
    },
    { ok: nextStatus === "BLOCKED" ? "Компания заблокирована" : "Компания активирована" , permission: "companies.write" },
  );
}

// ───────────────────────── Сотрудники компаний (User) ─────────────────────────

export async function adminUpdateStaffUser(userId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/users");
  return adminAct(
    back,
    async (admin) => {
      const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      const role = (opt(fd, "role") ?? target.role) as Role;
      const active = bool(fd, "active");
      const newPassword = opt(fd, "newPassword");
      const data: { role: Role; active: boolean; passwordHash?: string } = { role, active };
      if (newPassword) {
        if (newPassword.length < 6) throw new Error("Пароль — минимум 6 символов");
        data.passwordHash = await hashPassword(newPassword);
      }
      await prisma.user.update({ where: { id: userId }, data });
      if (!active) await prisma.session.deleteMany({ where: { userId } });
      await auditAdmin(admin, target.orgId, "admin.staff.update", "user", userId, {
        role,
        active,
        passwordReset: Boolean(newPassword),
      });
      revalidateAdmin();
    },
    { ok: "Данные пользователя обновлены" , permission: "users.manage" },
  );
}

export async function adminToggleUserActive(userId: string, nextActive: boolean) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      const target = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
      await prisma.user.update({ where: { id: userId }, data: { active: nextActive } });
      if (!nextActive) await prisma.session.deleteMany({ where: { userId } });
      await auditAdmin(admin, target.orgId, "admin.user.active", "user", userId, {
        active: nextActive,
        email: target.email,
      });
      revalidateAdmin();
    },
    { ok: nextActive ? "Пользователь активирован" : "Пользователь отключён" , permission: "users.manage" },
  );
}

// ───────────────────────── Физлица (Сделки Мурабаха) ─────────────────────────

export async function adminBlockPerson(personId: string, fd: FormData) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      const reason = opt(fd, "blockReason") || "Заблокирован администратором платформы";
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: { blockedAt: new Date(), blockReason: reason },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await auditAdmin(admin, null, "admin.person.block", "personAccount", personId, { reason });
      revalidateAdmin();
    },
    { ok: "Пользователь заблокирован, сессии завершены" , permission: "people.write" },
  );
}

export async function adminUnblockPerson(personId: string) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      await prisma.personAccount.update({
        where: { id: personId },
        data: { blockedAt: null, blockReason: null },
      });
      await auditAdmin(admin, null, "admin.person.unblock", "personAccount", personId);
      revalidateAdmin();
    },
    { ok: "Пользователь разблокирован" , permission: "people.write" },
  );
}

export async function adminUnlockPersonPin(personId: string) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      await prisma.personAccount.update({
        where: { id: personId },
        data: { pinFailedAttempts: 0, pinLockedUntil: null },
      });
      await auditAdmin(admin, null, "admin.person.unlock_pin", "personAccount", personId);
      revalidateAdmin();
    },
    { ok: "Блокировка PIN снята" , permission: "people.write" },
  );
}

export async function adminResetPersonPin(personId: string, fd: FormData) {
  return adminAct(
    "/admin/people",
    async (admin) => {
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
        await auditAdmin(admin, null, "admin.person.set_pin", "personAccount", personId);
      } else {
        await prisma.$transaction([
          prisma.personAccount.update({
            where: { id: personId },
            data: { mustResetPin: true, pinFailedAttempts: 0, pinLockedUntil: null },
          }),
          prisma.personSession.deleteMany({ where: { personId } }),
        ]);
        await auditAdmin(admin, null, "admin.person.force_reset_pin", "personAccount", personId);
      }
      revalidateAdmin();
    },
    { ok: "PIN-код сброшен" , permission: "people.write" },
  );
}

export async function adminEditPerson(personId: string, fd: FormData) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      await prisma.personAccount.update({
        where: { id: personId },
        data: {
          fullName: opt(fd, "fullName"),
          city: opt(fd, "city"),
          adminNote: opt(fd, "adminNote"),
        },
      });
      await auditAdmin(admin, null, "admin.person.edit", "personAccount", personId);
      revalidateAdmin();
    },
    { ok: "Профиль физлица обновлён" , permission: "people.write" },
  );
}

export async function adminVerifyPerson(personId: string) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      const sides = await prisma.personPassportPhoto.findMany({ where: { personId }, select: { side: true } });
      const has = new Set(sides.map((s) => s.side));
      if (!has.has("MAIN") || !has.has("REGISTRATION")) {
        throw new Error("Для верификации нужны оба фото паспорта: главная страница и прописка");
      }
      await prisma.personAccount.update({
        where: { id: personId },
        data: { verificationStatus: "VERIFIED", verifiedAt: new Date(), verificationNote: null },
      });
      await auditAdmin(admin, null, "admin.person.verify", "personAccount", personId);
      revalidateAdmin();
    },
    { ok: "Физлицо верифицировано" , permission: "people.write" },
  );
}

export async function adminRejectPersonVerification(personId: string, fd: FormData) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      const note = opt(fd, "verificationNote")?.slice(0, 300) ?? null;
      await prisma.personAccount.update({
        where: { id: personId },
        data: { verificationStatus: "REJECTED", verifiedAt: null, verificationNote: note },
      });
      await auditAdmin(admin, null, "admin.person.reject_verification", "personAccount", personId, { reason: note });
      revalidateAdmin();
    },
    { ok: "Верификация отклонена" , permission: "people.write" },
  );
}

export async function adminDeletePerson(personId: string) {
  return adminAct(
    "/admin/people",
    async (admin) => {
      const dealCount = await prisma.p2pDeal.count({
        where: { OR: [{ buyerId: personId }, { sellerId: personId }] },
      });
      if (dealCount > 0) {
        throw new Error("Нельзя удалить пользователя со сделками (" + dealCount + "). Используйте блокировку.");
      }
      await prisma.personAccount.delete({ where: { id: personId } });
      await auditAdmin(admin, null, "admin.person.delete", "personAccount", personId);
      revalidateAdmin();
    },
    { ok: "Пользователь удалён" , permission: "companies.delete" },
  );
}

export async function adminCancelP2pDeal(dealId: string, fd: FormData) {
  return adminAct(
    "/admin/deals",
    async (admin) => {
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
      await auditAdmin(admin, deal.selectedOrgId, "admin.p2p.cancel", "p2pDeal", dealId, { code: deal.code, reason });
      revalidateAdmin();
    },
    { ok: "Сделка отменена" , permission: "deals.write" },
  );
}

export async function adminUpdateFeeStatus(feeId: string, nextStatus: "PAID" | "WAIVED", returnTo?: string) {
  const back = safeBack(returnTo, "/admin/revenue");
  return adminAct(
    back,
    async (admin) => {
      const fee = await prisma.platformFeeAccrual.update({
        where: { id: feeId },
        data: { status: nextStatus, paidAt: nextStatus === "PAID" ? new Date() : null },
      });
      await auditAdmin(admin, fee.orgId, "admin.fee." + nextStatus.toLowerCase(), "platformFeeAccrual", feeId, {
        feeAmount: fee.feeAmount,
      });
      revalidateAdmin();
    },
    { ok: nextStatus === "PAID" ? "Комиссия отмечена оплаченной" : "Комиссия списана" , permission: "revenue.write" },
  );
}

export async function adminDeleteBlacklistEntry(entryId: string) {
  return adminAct(
    "/admin/system",
    async (admin) => {
      const entry = await prisma.blacklistEntry.findUnique({ where: { id: entryId } });
      if (!entry) throw new Error("Запись чёрного списка не найдена");
      await prisma.blacklistEntry.delete({ where: { id: entryId } });
      await auditAdmin(admin, entry.orgId, "blacklist.remove", "blacklistEntry", entryId, {
        fullName: entry.fullName,
        phone: entry.phone,
      });
      revalidateAdmin();
    },
    { ok: "Запись удалена из чёрного списка" , permission: "verification" },
  );
}

// ───────────────────────── Компании (создание / удаление / реквизиты) ─────────────────────────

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

export async function adminCreateCompany(fd: FormData) {
  return adminAct(
    "/admin/companies",
    async (admin) => {
      const name = str(fd, "companyName");
      const ownerName = str(fd, "ownerName");
      const email = checkEmail(str(fd, "email"));
      const password = (fd.get("password") ?? "").toString();
      if (password.length < 6) throw new Error("Пароль — минимум 6 символов");
      const phone = opt(fd, "phone");
      const plan = opt(fd, "plan") ?? "start";
      await assertValidPlanCode(plan);
      const status = (opt(fd, "status") ?? "TRIAL") as SubscriptionStatus;
      if (!["TRIAL", "ACTIVE", "EXPIRED", "BLOCKED"].includes(status)) throw new Error("Неверный статус");
      const billingModel = (opt(fd, "billingModel") ?? "SUBSCRIPTION") as BillingModel;
      if (!["SUBSCRIPTION", "SALES_PERCENT", "HYBRID"].includes(billingModel)) throw new Error("Неверная модель биллинга");
      const salesFeeBps = percent(fd, "salesFeePercent");
      if (salesFeeBps < 0 || salesFeeBps > 5000) throw new Error("Комиссия с продаж — от 0 до 50%");
      const exchangeEnabled = bool(fd, "exchangeEnabled");
      const exchangeVerified = bool(fd, "exchangeVerified");
      const reqParsed = parseAndValidateRequisites({
        legalName: opt(fd, "legalName"),
        inn: opt(fd, "inn"),
      });
      if (!reqParsed.ok) throw new Error(reqParsed.error);
      await assertNotBlacklisted({ phone, inn: reqParsed.data.inn }, "Создание компании недоступно");
      if (await prisma.user.findUnique({ where: { email } })) throw new Error("Пользователь с таким e-mail уже есть");
      const code = await makeUniqueOrgCode(name, opt(fd, "slug"));
      const dbPlan = await prisma.billingPlan.findUnique({ where: { code: plan.toLowerCase() }, select: { trialDays: true } });
      const trialDays = dbPlan?.trialDays ?? (parseInt(process.env.TRIAL_DAYS ?? "14", 10) || 14);
      const passwordHash = await hashPassword(password);
      const org = await prisma.$transaction(async (tx) => {
        const o = await tx.organization.create({
          data: {
            name,
            phone,
            email,
            legalName: reqParsed.data.legalName,
            inn: reqParsed.data.inn,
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
          data: {
            orgId: o.id,
            userId: null,
            action: "admin.org.create",
            entity: "organization",
            entityId: o.id,
            details: { name, code, owner: owner.email, plan, status, billingModel, adminId: admin.id, adminEmail: admin.email, by: admin.email },
          },
        });
        return o;
      });
      revalidateAdmin();
      return "/admin/companies/" + org.id;
    },
    { ok: "Компания и владелец созданы" , permission: "companies.delete" },
  );
}

export async function adminDeleteCompany(orgId: string) {
  return adminAct(
    "/admin/companies",
    async (admin) => {
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true, code: true } });
      if (!org) throw new Error("Компания не найдена");
      await auditAdmin(admin, null, "admin.org.delete", "organization", orgId, { name: org.name, code: org.code }, orgId);
      await prisma.organization.delete({ where: { id: orgId } });
      revalidateAdmin();
    },
    { ok: "Компания удалена вместе со всеми её данными" , permission: "companies.delete" },
  );
}

export async function adminUpdateCompanyInfo(orgId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/companies/" + orgId);
  return adminAct(
    back,
    async (admin) => {
      const name = str(fd, "companyName");
      const email = opt(fd, "email");
      const phone = opt(fd, "phone");
      const reqParsed = parseAndValidateRequisites({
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
      if (!reqParsed.ok) throw new Error(reqParsed.error);
      await assertNotBlacklisted({ phone, inn: reqParsed.data.inn }, "Сохранение данных компании недоступно");
      const data: Prisma.OrganizationUpdateInput = {
        name,
        email: email ? checkEmail(email) : null,
        phone,
        ...reqParsed.data,
        blacklistEnabled: bool(fd, "blacklistEnabled"),
        storefrontEnabled: bool(fd, "storefrontEnabled"),
      };
      const slug = opt(fd, "slug");
      if (slug) {
        data.code = await (async () => {
          const code = slug.toLowerCase();
          const cur = await prisma.organization.findUniqueOrThrow({ where: { id: orgId }, select: { code: true } });
          if (code === cur.code) return code;
          return makeUniqueOrgCode(name, code);
        })();
      }
      await prisma.organization.update({ where: { id: orgId }, data });
      await auditAdmin(admin, orgId, "admin.org.info", "organization", orgId, { ...data });
      revalidateAdmin();
    },
    { ok: "Данные компании сохранены" , permission: "companies.write" },
  );
}

// ───────────────────────── Пользователи компаний ─────────────────────────

export async function adminCreateUser(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/users");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true } });
      if (!org) throw new Error("Компания не найдена");
      const name = str(fd, "name");
      const email = checkEmail(str(fd, "email"));
      const password = (fd.get("password") ?? "").toString();
      if (password.length < 6) throw new Error("Пароль — минимум 6 символов");
      const role = parseRole(opt(fd, "role"), "MANAGER");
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
          canDelete: role === "OWNER",
          seeAllClients: role === "OWNER",
        },
      });
      await auditAdmin(admin, orgId, "admin.user.create", "user", created.id, { email, role });
      revalidateAdmin();
    },
    { ok: "Пользователь создан" , permission: "users.manage" },
  );
}

export async function adminDeleteUser(userId: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/users");
  return adminAct(
    back,
    async (admin) => {
      const target = await prisma.user.findUnique({ where: { id: userId } });
      if (!target) throw new Error("Пользователь не найден");
      if (target.role === "OWNER") {
        const owners = await prisma.user.count({ where: { orgId: target.orgId, role: "OWNER", active: true } });
        if (target.active && owners <= 1) throw new Error("Нельзя удалить единственного активного владельца компании");
      }
      await prisma.user.delete({ where: { id: userId } });
      await auditAdmin(admin, target.orgId, "admin.user.delete", "user", userId, { email: target.email });
      revalidateAdmin();
    },
    { ok: "Пользователь удалён" , permission: "users.manage" },
  );
}

// ───────────────────────── Договоры и заявки ─────────────────────────

export async function adminSetContractStatus(contractId: string, next: "CLOSED" | "CANCELLED" | "ACTIVE", fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/contracts");
  return adminAct(
    back,
    async (admin) => {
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
      await auditAdmin(admin, c.orgId, "admin.contract." + next.toLowerCase(), "contract", contractId, { number: c.number, from: c.status, reason });
      revalidateAdmin();
    },
    { ok: next === "CLOSED" ? "Договор закрыт" : next === "CANCELLED" ? "Договор отменён" : "Договор снова действующий" , permission: "system.manage" },
  );
}

const APP_STATUSES: ApplicationStatus[] = ["NEW", "IN_REVIEW", "NEEDS_INFO", "APPROVED", "REJECTED", "CANCELLED", "CONTRACTED"];

export async function adminSetApplicationStatus(appId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/applications");
  return adminAct(
    back,
    async (admin) => {
      const status = str(fd, "status") as ApplicationStatus;
      if (!APP_STATUSES.includes(status)) throw new Error("Неверный статус заявки");
      const a = await prisma.application.findUnique({ where: { id: appId } });
      if (!a) throw new Error("Заявка не найдена");
      if (status === "CONTRACTED" && !a.contractId) throw new Error("Статус «Оформлен договор» ставится только при наличии договора по заявке");
      const decisionNote = opt(fd, "note");
      await prisma.application.update({
        where: { id: appId },
        data: {
          status,
          ...(decisionNote !== null ? { note: decisionNote } : {}),
          decidedAt: ["APPROVED", "REJECTED", "CANCELLED"].includes(status) ? new Date() : a.decidedAt,
        },
      });
      await auditAdmin(admin, a.orgId, "admin.application.status", "application", appId, {
        from: a.status,
        to: status,
        ...(decisionNote ? { note: decisionNote } : {}),
      });
      revalidateAdmin();
    },
    { ok: "Статус заявки изменён", permission: "companies.write" },
  );
}

export async function adminUpdateApplication(appId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/applications");
  return adminAct(
    back,
    async (admin) => {
      const a = await prisma.application.findUnique({ where: { id: appId } });
      if (!a) throw new Error("Заявка не найдена");
      const fullName = str(fd, "fullName");
      const phone = normalizePhone(str(fd, "phone"));
      const productName = str(fd, "productName");
      const price = money(fd, "price");
      const downPayment = optMoney(fd, "downPayment") ?? 0;
      const termMonths = int(fd, "termMonths");
      const note = opt(fd, "note");
      if (price <= 0) throw new Error("Цена товара должна быть больше нуля");
      if (downPayment < 0 || downPayment >= price) throw new Error("Первый взнос должен быть меньше цены товара");
      if (termMonths < 1 || termMonths > 120) throw new Error("Срок должен быть от 1 до 120 месяцев");
      await prisma.application.update({
        where: { id: appId },
        data: { fullName, phone, productName, price, downPayment, termMonths, note },
      });
      await auditAdmin(admin, a.orgId, "admin.application.update", "application", appId, {
        fullName,
        productName,
        price,
        termMonths,
      });
      revalidateAdmin();
    },
    { ok: "Заявка обновлена", permission: "companies.write" },
  );
}

export async function adminDeleteApplication(appId: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/applications");
  return adminAct(
    back,
    async (admin) => {
      const a = await prisma.application.findUnique({ where: { id: appId } });
      if (!a) throw new Error("Заявка не найдена");
      await prisma.application.delete({ where: { id: appId } });
      await auditAdmin(admin, a.orgId, "admin.application.delete", "application", appId, { fullName: a.fullName, status: a.status });
      revalidateAdmin();
    },
    { ok: "Заявка удалена", permission: "companies.delete" },
  );
}

// ───────────────────────── База: обращения, API-ключи, вебхуки ─────────────────────────

export async function adminResolveMessage(messageId: string) {
  return adminAct(
    "/admin/entities?tab=messages",
    async (admin) => {
      const m = await prisma.clientMessage.update({ where: { id: messageId }, data: { readAt: new Date() } });
      await auditAdmin(admin, m.orgId, "admin.message.resolve", "clientMessage", messageId);
      revalidateAdmin();
    },
    { ok: "Обращение отмечено решённым" , permission: "system.manage" },
  );
}

export async function adminRevokeApiKey(keyId: string) {
  return adminAct(
    "/admin/entities?tab=messages",
    async (admin) => {
      const k = await prisma.apiKey.update({ where: { id: keyId }, data: { revokedAt: new Date() } });
      await auditAdmin(admin, k.orgId, "admin.apikey.revoke", "apiKey", keyId, { name: k.name, prefix: k.prefix });
      revalidateAdmin();
    },
    { ok: "API-ключ отозван" , permission: "system.manage" },
  );
}

export async function adminDeleteApiKey(keyId: string) {
  return adminAct(
    "/admin/entities?tab=messages",
    async (admin) => {
      const k = await prisma.apiKey.findUnique({ where: { id: keyId } });
      if (!k) throw new Error("API-ключ не найден");
      await prisma.apiKey.delete({ where: { id: keyId } });
      await auditAdmin(admin, k.orgId, "admin.apikey.delete", "apiKey", keyId, { name: k.name, prefix: k.prefix });
      revalidateAdmin();
    },
    { ok: "API-ключ удалён" , permission: "system.manage" },
  );
}

export async function adminToggleWebhook(webhookId: string, active: boolean) {
  return adminAct(
    "/admin/entities?tab=messages",
    async (admin) => {
      const w = await prisma.webhook.update({ where: { id: webhookId }, data: { active } });
      await auditAdmin(admin, w.orgId, active ? "admin.webhook.enable" : "admin.webhook.disable", "webhook", webhookId, { url: w.url });
      revalidateAdmin();
    },
    { ok: active ? "Вебхук включён" : "Вебхук отключён" , permission: "system.manage" },
  );
}

export async function adminDeleteWebhook(webhookId: string) {
  return adminAct(
    "/admin/entities?tab=messages",
    async (admin) => {
      const w = await prisma.webhook.findUnique({ where: { id: webhookId } });
      if (!w) throw new Error("Вебхук не найден");
      await prisma.webhook.delete({ where: { id: webhookId } });
      await auditAdmin(admin, w.orgId, "admin.webhook.delete", "webhook", webhookId, { url: w.url });
      revalidateAdmin();
    },
    { ok: "Вебхук удалён" , permission: "system.manage" },
  );
}

// ───────────────────────── Чёрный список ─────────────────────────

export async function adminAddBlacklistEntry(fd: FormData) {
  return adminAct(
    "/admin/system",
    async (admin) => {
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
      await auditAdmin(admin, orgId, "admin.blacklist.add", "blacklistEntry", entry.id, { fullName, phone });
      revalidateAdmin();
    },
    { ok: "Запись добавлена в чёрный список" , permission: "verification" },
  );
}

// ───────────────────────── Тарифы и биллинг ─────────────────────────

function parseOptionalNonNegInt(fd: FormData, key: string, label: string): number | null {
  const raw = opt(fd, key);
  if (raw == null) return null;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(label + ": укажите целое число ≥ 0 или оставьте пустым для безлимита");
  return n;
}

function parseNonNegInt(fd: FormData, key: string, label: string, def = 0): number {
  const raw = opt(fd, key);
  if (raw == null) return def;
  const n = parseInt(raw, 10);
  if (!Number.isFinite(n) || n < 0) throw new Error(label + ": укажите целое число ≥ 0");
  return n;
}

export async function adminCreateBillingPlan(fd: FormData) {
  return adminAct(
    "/admin/billing?tab=plans",
    async (admin) => {
      await ensureDefaultBillingPlans();
      const rawCode = str(fd, "code");
      const code = normalizePlanCode(rawCode);
      if (!code || code.length < 2 || code.length > 32) {
        throw new Error("Код тарифа — от 2 до 32 латинских символов, цифр или _");
      }
      const existing = await prisma.billingPlan.findUnique({ where: { code }, select: { id: true } });
      if (existing) throw new Error("Тариф с кодом «" + code + "» уже существует");

      const name = str(fd, "name");
      const description = opt(fd, "description");
      const priceMonthlyRub = parseNonNegInt(fd, "priceMonthlyRub", "Цена в месяц", 0);
      const priceYearlyRub = parseNonNegInt(fd, "priceYearlyRub", "Цена в год", 0);
      const trialDays = parseNonNegInt(fd, "trialDays", "Срок триала", 14);
      const maxContracts = parseOptionalNonNegInt(fd, "maxContracts", "Лимит договоров");
      const maxUsers = parseOptionalNonNegInt(fd, "maxUsers", "Лимит сотрудников");
      const maxDeals = parseOptionalNonNegInt(fd, "maxDeals", "Лимит сделок Мурабаха");
      const maxEntities = parseOptionalNonNegInt(fd, "maxEntities", "Лимит юрлиц/ИП");
      const maxCashboxes = parseOptionalNonNegInt(fd, "maxCashboxes", "Лимит касс");
      const maxInvestors = parseOptionalNonNegInt(fd, "maxInvestors", "Лимит инвесторов");
      const featuresText = opt(fd, "featuresText");
      const sortOrder = parseNonNegInt(fd, "sortOrder", "Порядок сортировки", 100);
      const storefront = bool(fd, "storefront");
      const api = bool(fd, "api");
      const autoReminders = bool(fd, "autoReminders");
      const active = bool(fd, "active");

      const plan = await prisma.billingPlan.create({
        data: {
          code,
          name,
          description,
          priceMonthlyRub,
          priceYearlyRub,
          trialDays,
          maxContracts,
          maxUsers,
          maxDeals,
          maxEntities,
          maxCashboxes,
          maxInvestors,
          storefront,
          api,
          autoReminders,
          featuresText,
          sortOrder,
          active,
        },
      });
      await auditAdmin(admin, null, "admin.plan.create", "billing_plan", plan.id, {
        code,
        name,
        priceMonthlyRub,
        priceYearlyRub,
      });
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Тарифный план создан" , permission: "billing.write" },
  );
}

export async function adminSaveBillingPlan(planId: string, fd: FormData) {
  return adminAct(
    "/admin/billing?tab=plans",
    async (admin) => {
      const existing = await prisma.billingPlan.findUnique({ where: { id: planId } });
      if (!existing) throw new Error("Тариф не найден");

      const name = str(fd, "name");
      const description = opt(fd, "description");
      const priceMonthlyRub = parseNonNegInt(fd, "priceMonthlyRub", "Цена в месяц", existing.priceMonthlyRub);
      const priceYearlyRub = parseNonNegInt(fd, "priceYearlyRub", "Цена в год", existing.priceYearlyRub);
      const trialDays = parseNonNegInt(fd, "trialDays", "Срок триала", existing.trialDays);
      const maxContracts = parseOptionalNonNegInt(fd, "maxContracts", "Лимит договоров");
      const maxUsers = parseOptionalNonNegInt(fd, "maxUsers", "Лимит сотрудников");
      const maxDeals = parseOptionalNonNegInt(fd, "maxDeals", "Лимит сделок Мурабаха");
      const maxEntities = parseOptionalNonNegInt(fd, "maxEntities", "Лимит юрлиц/ИП");
      const maxCashboxes = parseOptionalNonNegInt(fd, "maxCashboxes", "Лимит касс");
      const maxInvestors = parseOptionalNonNegInt(fd, "maxInvestors", "Лимит инвесторов");
      const featuresText = opt(fd, "featuresText");
      const sortOrder = parseNonNegInt(fd, "sortOrder", "Порядок сортировки", existing.sortOrder);
      const storefront = bool(fd, "storefront");
      const api = bool(fd, "api");
      const autoReminders = bool(fd, "autoReminders");
      const active = bool(fd, "active");

      await prisma.billingPlan.update({
        where: { id: planId },
        data: {
          name,
          description,
          priceMonthlyRub,
          priceYearlyRub,
          trialDays,
          maxContracts,
          maxUsers,
          maxDeals,
          maxEntities,
          maxCashboxes,
          maxInvestors,
          storefront,
          api,
          autoReminders,
          featuresText,
          sortOrder,
          active,
        },
      });
      await auditAdmin(admin, null, "admin.plan.update", "billing_plan", planId, {
        code: existing.code,
        name,
        priceMonthlyRub,
        priceYearlyRub,
        maxContracts,
        maxUsers,
        maxDeals,
        active,
      });
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Тарифный план обновлён" , permission: "billing.write" },
  );
}

export async function adminDeleteBillingPlan(planId: string, fd?: FormData) {
  return adminAct(
    "/admin/billing?tab=plans",
    async (admin) => {
      const plan = await prisma.billingPlan.findUnique({ where: { id: planId } });
      if (!plan) throw new Error("Тариф не найден");
      const totalPlans = await prisma.billingPlan.count();
      if (totalPlans <= 1) {
        throw new Error("Нельзя удалить единственный тарифный план на платформе");
      }
      const assignedCount = await prisma.organization.count({
        where: { plan: { equals: plan.code, mode: "insensitive" } },
      });
      const fallbackCode = fd ? opt(fd, "fallbackPlanCode")?.toLowerCase() : undefined;
      if (assignedCount > 0) {
        if (!fallbackCode) {
          throw new Error("На тарифе «" + plan.name + "» сейчас " + assignedCount + " компаний. Выберите тариф для переноса компаний перед удалением.");
        }
        if (fallbackCode === plan.code.toLowerCase()) {
          throw new Error("Выберите другой тариф для переноса компаний");
        }
        const fallback = await prisma.billingPlan.findUnique({ where: { code: fallbackCode } });
        if (!fallback) throw new Error("Целевой тариф для переноса не найден");
        await prisma.$transaction([
          prisma.organization.updateMany({
            where: { plan: { equals: plan.code, mode: "insensitive" } },
            data: { plan: fallback.code },
          }),
          prisma.billingPlan.delete({ where: { id: planId } }),
        ]);
        await auditAdmin(admin, null, "admin.plan.delete", "billing_plan", planId, {
          code: plan.code,
          name: plan.name,
          reassignedCount: assignedCount,
          fallbackPlanCode: fallback.code,
        });
      } else {
        await prisma.billingPlan.delete({ where: { id: planId } });
        await auditAdmin(admin, null, "admin.plan.delete", "billing_plan", planId, {
          code: plan.code,
          name: plan.name,
        });
      }
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Тарифный план удалён", permission: "billing.write" },
  );
}

export async function adminCreateInvoice(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/billing?tab=invoices");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");

      const planCode = await assertValidPlanCode(str(fd, "planCode"));
      const periodMonths = parseNonNegInt(fd, "periodMonths", "Период (мес.)", 1);
      if (periodMonths < 1 || periodMonths > 60) throw new Error("Период — от 1 до 60 месяцев");

      const baseAmountRub = parseNonNegInt(fd, "amountRub", "Сумма (₽)", 0);
      if (baseAmountRub < 0) throw new Error("Сумма не может быть отрицательной");

      const dueAt = optDate(fd, "dueAt");
      const paymentMethod = opt(fd, "paymentMethod");
      let comment = opt(fd, "comment");
      const promoCodeRaw = opt(fd, "promoCode");
      let amountRub = baseAmountRub;
      let appliedPromoCode: string | null = null;
      let appliedDiscountRub = 0;

      const number = await generateNextInvoiceNumber();

      const inv = await prisma.$transaction(async (tx) => {
        if (promoCodeRaw) {
          const normalized = normalizePromoCode(promoCodeRaw);
          if (!normalized) throw new Error("Некорректный формат промокода");
          const promo = await tx.promoCode.findUnique({ where: { code: normalized } });
          if (!promo) throw new Error(`Промокод «${normalized}» не найден`);
          const check = validatePromoForUse(promo, new Date());
          if (!check.ok) throw new Error(check.reason);

          const calc = applyPromoCalculation(promo, baseAmountRub);
          amountRub = calc.finalAmountRub;
          appliedPromoCode = promo.code;
          appliedDiscountRub = calc.discountRub;

          const existingRedemption = await tx.promoRedemption.findUnique({
            where: { promoCodeId_orgId: { promoCodeId: promo.id, orgId } },
            select: { id: true, discountRub: true },
          });
          if (!existingRedemption) {
            const inc = await tx.promoCode.updateMany({
              where: {
                id: promo.id,
                active: true,
                ...(promo.maxUses != null ? { usedCount: { lt: promo.maxUses } } : {}),
              },
              data: { usedCount: { increment: 1 } },
            });
            if (inc.count === 0) throw new Error("Лимит использований промокода исчерпан");
            await tx.promoRedemption.create({
              data: {
                promoCodeId: promo.id,
                orgId,
                discountRub: calc.discountRub,
                bonusDays: calc.bonusDays,
              },
            });
          } else if (calc.discountRub > 0) {
            await tx.promoRedemption.update({
              where: { id: existingRedemption.id },
              data: { discountRub: existingRedemption.discountRub + calc.discountRub },
            });
          }

          const promoNote =
            calc.discountRub > 0
              ? `Промокод ${promo.code}: скидка ${calc.discountRub.toLocaleString("ru-RU")} ₽`
              : `Промокод ${promo.code}`;
          comment = comment ? `${comment} · ${promoNote}` : promoNote;
        }

        return tx.subscriptionInvoice.create({
          data: {
            number,
            orgId,
            planCode,
            amountRub,
            periodMonths,
            status: "PENDING",
            paymentMethod,
            dueAt,
            comment,
            createdByAdminEmail: admin.email,
          },
        });
      });

      await auditAdmin(admin, orgId, "admin.invoice.create", "subscription_invoice", inv.id, {
        number: inv.number,
        planCode,
        amountRub,
        baseAmountRub,
        promoCode: appliedPromoCode,
        discountRub: appliedDiscountRub,
        periodMonths,
        paymentMethod,
      });
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Счёт выставлен" , permission: "billing.write" },
  );
}

export async function adminMarkInvoicePaid(invoiceId: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/billing?tab=invoices");
  return adminAct(
    back,
    async (admin) => {
      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        const inv = await tx.subscriptionInvoice.findUnique({
          where: { id: invoiceId },
          include: { org: { select: { id: true, name: true, paidUntil: true, plan: true, subscriptionStatus: true } } },
        });
        if (!inv) throw new Error("Счёт не найден");
        if (inv.status === "PAID") throw new Error("Счёт уже отмечен оплаченным");
        if (inv.status === "CANCELED") throw new Error("Отменённый счёт нельзя отметить оплаченным");

        const nextPaidUntil = computeNewSubscriptionEnd(inv.org.paidUntil, inv.periodMonths, now);

        await tx.subscriptionInvoice.update({
          where: { id: inv.id },
          data: { status: "PAID", paidAt: now },
        });
        await tx.organization.update({
          where: { id: inv.orgId },
          data: {
            plan: inv.planCode,
            subscriptionStatus: "ACTIVE",
            paidUntil: nextPaidUntil,
          },
        });
        await tx.auditLog.create({
          data: {
            orgId: inv.orgId,
            userId: null,
            action: "admin.invoice.paid",
            entity: "subscription_invoice",
            entityId: inv.id,
            details: {
              number: inv.number,
              planCode: inv.planCode,
              amountRub: inv.amountRub,
              periodMonths: inv.periodMonths,
              paidUntil: nextPaidUntil.toISOString(),
              adminId: admin.id,
              adminEmail: admin.email,
              by: admin.email,
            },
          },
        });
        return {
          number: inv.number,
          orgName: inv.org.name,
          amountRub: inv.amountRub,
          planCode: inv.planCode,
          periodMonths: inv.periodMonths,
        };
      });
      void sendAdminTelegramAlert("newInvoicePaid", {
        orgName: result.orgName,
        number: result.number,
        amountRub: result.amountRub,
        planCode: result.planCode,
        periodMonths: result.periodMonths,
        adminEmail: admin.email,
      }).catch(() => {});
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Счёт оплачен, подписка компании продлена" , permission: "billing.write" },
  );
}

export async function adminCancelInvoice(invoiceId: string, returnTo?: string, fd?: FormData) {
  const back = safeBack(returnTo, "/admin/billing?tab=invoices");
  return adminAct(
    back,
    async (admin) => {
      const inv = await prisma.subscriptionInvoice.findUnique({ where: { id: invoiceId } });
      if (!inv) throw new Error("Счёт не найден");
      if (inv.status !== "PENDING") throw new Error("Отменить можно только ожидающий оплаты счёт");
      const reason = fd ? opt(fd, "reason") : undefined;
      const cancelNote = reason
        ? "Отменён администратором: " + reason
        : "Отменён администратором";
      const nextComment = inv.comment ? inv.comment + " · " + cancelNote : cancelNote;
      await prisma.subscriptionInvoice.update({
        where: { id: inv.id },
        data: { status: "CANCELED", comment: nextComment },
      });
      await auditAdmin(admin, inv.orgId, "admin.invoice.cancel", "subscription_invoice", inv.id, {
        number: inv.number,
        amountRub: inv.amountRub,
        reason: reason ?? undefined,
      });
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Счёт отменён", permission: "billing.write" },
  );
}

export async function adminExtendOrg30Days(orgId: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/billing?tab=expiring");
  return adminAct(
    back,
    async (admin) => {
      const org = await prisma.organization.findUnique({
        where: { id: orgId },
        select: { id: true, name: true, paidUntil: true, subscriptionStatus: true },
      });
      if (!org) throw new Error("Компания не найдена");
      const now = new Date();
      const base = org.paidUntil && org.paidUntil.getTime() > now.getTime() ? org.paidUntil : now;
      const nextPaidUntil = addDays(new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate())), 30);
      await prisma.organization.update({
        where: { id: orgId },
        data: {
          subscriptionStatus: "ACTIVE",
          paidUntil: nextPaidUntil,
        },
      });
      await auditAdmin(admin, orgId, "admin.org.extend", "organization", orgId, {
        days: 30,
        paidUntil: nextPaidUntil.toISOString(),
      });
      revalidateAdmin();
      revalidatePath("/settings");
    },
    { ok: "Подписка продлена на 30 дней" , permission: "companies.write" },
  );
}

// ───────────────────────── Очередь верификации паспортов и антифрод ─────────────────────────

function verificationBack(fd: FormData): string {
  return safeBack(opt(fd, "back"), "/admin/verification");
}

export async function adminVerificationApprove(personId: string, fd: FormData) {
  return adminAct(
    verificationBack(fd),
    async (admin) => {
      const sides = await prisma.personPassportPhoto.findMany({ where: { personId }, select: { side: true } });
      const has = new Set(sides.map((s) => s.side));
      if (!has.has("MAIN") || !has.has("REGISTRATION")) {
        throw new Error("Для подтверждения нужны оба фото паспорта: главный разворот и прописка");
      }
      await prisma.personAccount.update({
        where: { id: personId },
        data: { verificationStatus: "VERIFIED", verifiedAt: new Date(), verificationNote: null },
      });
      await auditAdmin(admin, null, "admin.person.verify", "personAccount", personId, { source: "verification_queue" });
      revalidateAdmin();
    },
    { ok: "Паспорт подтверждён, физлицо верифицировано" , permission: "verification" },
  );
}

export async function adminVerificationReject(personId: string, fd: FormData) {
  return adminAct(
    verificationBack(fd),
    async (admin) => {
      const preset = opt(fd, "presetReason");
      const custom = opt(fd, "verificationNote");
      const note = [preset, custom].filter(Boolean).join(". ").slice(0, 300) || null;
      if (!note) throw new Error("Укажите причину отклонения");
      await prisma.personAccount.update({
        where: { id: personId },
        data: { verificationStatus: "REJECTED", verifiedAt: null, verificationNote: note },
      });
      await auditAdmin(admin, null, "admin.person.reject_verification", "personAccount", personId, {
        reason: note,
        source: "verification_queue",
      });
      revalidateAdmin();
    },
    { ok: "Верификация отклонена" , permission: "verification" },
  );
}

/** Добавляет телефон и паспорт физлица в антифрод-чёрный список, отклоняет верификацию и блокирует аккаунт. */
export async function adminVerificationBlacklist(personId: string, fd: FormData) {
  return adminAct(
    verificationBack(fd),
    async (admin) => {
      const person = await prisma.personAccount.findUnique({
        where: { id: personId },
        select: { id: true, phone: true, passport: true, fullName: true },
      });
      if (!person) throw new Error("Физлицо не найдено");
      const reason = (opt(fd, "reason") || "Добавлен из очереди верификации паспортов").slice(0, 300);
      const items: { type: AntifraudType; raw: string }[] = [];
      if (person.phone) items.push({ type: "PHONE", raw: person.phone });
      if (person.passport) items.push({ type: "PASSPORT", raw: person.passport });
      const added: string[] = [];
      for (const it of items) {
        const normalizedValue = normalizeByType(it.type, it.raw);
        if (validateBlacklistValue(it.type, normalizedValue)) continue;
        await prisma.platformBlacklistEntry.upsert({
          where: { type_normalizedValue: { type: it.type, normalizedValue } },
          create: {
            type: it.type,
            normalizedValue,
            rawValue: it.raw,
            reason,
            active: true,
            createdByAdminEmail: admin.email,
          },
          update: { active: true, reason, rawValue: it.raw },
        });
        added.push(it.type);
      }
      if (!added.length) throw new Error("У физлица нет корректного телефона или паспорта для чёрного списка");
      await prisma.$transaction([
        prisma.personAccount.update({
          where: { id: personId },
          data: {
            verificationStatus: "REJECTED",
            verifiedAt: null,
            verificationNote: "Данные внесены в чёрный список платформы",
            blockedAt: new Date(),
            blockReason: "Чёрный список платформы: " + reason,
          },
        }),
        prisma.personSession.deleteMany({ where: { personId } }),
      ]);
      await auditAdmin(admin, null, "admin.antifraud.person_blacklist", "personAccount", personId, {
        types: added,
        reason,
        fullName: person.fullName,
      });
      revalidateAdmin();
    },
    { ok: "Физлицо внесено в чёрный список, верификация отклонена, аккаунт заблокирован" , permission: "verification" },
  );
}

export async function adminAddAntifraudEntry(fd: FormData) {
  return adminAct(
    "/admin/verification?tab=blacklist",
    async (admin) => {
      const typeRaw = str(fd, "type").toUpperCase();
      if (!isAntifraudType(typeRaw)) throw new Error("Выберите тип: телефон, паспорт или ИНН");
      const rawValue = str(fd, "value").slice(0, 64);
      const reason = str(fd, "reason").slice(0, 300);
      const normalizedValue = normalizeByType(typeRaw, rawValue);
      const invalid = validateBlacklistValue(typeRaw, normalizedValue);
      if (invalid) throw new Error(invalid);
      const existing = await prisma.platformBlacklistEntry.findUnique({
        where: { type_normalizedValue: { type: typeRaw, normalizedValue } },
      });
      const entry = await prisma.platformBlacklistEntry.upsert({
        where: { type_normalizedValue: { type: typeRaw, normalizedValue } },
        create: { type: typeRaw, normalizedValue, rawValue, reason, active: true, createdByAdminEmail: admin.email },
        update: { active: true, reason, rawValue },
      });
      await auditAdmin(admin, null, existing ? "admin.antifraud.update" : "admin.antifraud.add", "platformBlacklistEntry", entry.id, {
        type: typeRaw,
        value: rawValue,
        reason,
        reactivated: existing ? !existing.active : undefined,
      });
      revalidateAdmin();
    },
    { ok: "Запись сохранена в чёрном списке" , permission: "verification" },
  );
}

export async function adminToggleAntifraudEntry(entryId: string) {
  return adminAct(
    "/admin/verification?tab=blacklist",
    async (admin) => {
      const entry = await prisma.platformBlacklistEntry.findUnique({ where: { id: entryId } });
      if (!entry) throw new Error("Запись чёрного списка не найдена");
      const next = !entry.active;
      await prisma.platformBlacklistEntry.update({ where: { id: entryId }, data: { active: next } });
      await auditAdmin(admin, null, next ? "admin.antifraud.activate" : "admin.antifraud.deactivate", "platformBlacklistEntry", entryId, {
        type: entry.type,
        value: entry.rawValue,
      });
      revalidateAdmin();
    },
    { ok: "Статус записи изменён" , permission: "verification" },
  );
}

export async function adminDeleteAntifraudEntry(entryId: string) {
  return adminAct(
    "/admin/verification?tab=blacklist",
    async (admin) => {
      const entry = await prisma.platformBlacklistEntry.findUnique({ where: { id: entryId } });
      if (!entry) throw new Error("Запись чёрного списка не найдена");
      await prisma.platformBlacklistEntry.delete({ where: { id: entryId } });
      await auditAdmin(admin, null, "admin.antifraud.delete", "platformBlacklistEntry", entryId, {
        type: entry.type,
        value: entry.rawValue,
        reason: entry.reason,
      });
      revalidateAdmin();
    },
    { ok: "Запись удалена из чёрного списка" , permission: "verification" },
  );
}

// ───────────────────────── Системные баннеры и уведомления ─────────────────────────

function readAnnouncementForm(fd: FormData) {
  const title = str(fd, "title").slice(0, 150);
  const body = str(fd, "body").slice(0, 2000);
  const levelRaw = opt(fd, "level") ?? "INFO";
  const audienceRaw = opt(fd, "audience") ?? "ALL";
  if (!isAnnouncementLevel(levelRaw)) throw new Error("Неверный уровень важности");
  if (!isAnnouncementAudience(audienceRaw)) throw new Error("Неверная аудитория");
  const linkRaw = opt(fd, "linkUrl");
  let linkUrl: string | null = null;
  if (linkRaw) {
    if (linkRaw.length > 500) throw new Error("Ссылка слишком длинная");
    linkUrl = sanitizeAnnouncementLink(linkRaw);
    if (!linkUrl) throw new Error("Недопустимая ссылка: разрешены внутренние пути вида «/…» или адреса http:// и https://");
  }
  const linkLabel = opt(fd, "linkLabel")?.slice(0, 60) ?? null;
  const startsAt = parseMoscowDateTimeLocal(opt(fd, "startsAt"));
  const endsAt = parseMoscowDateTimeLocal(opt(fd, "endsAt"));
  if (startsAt && endsAt && endsAt <= startsAt) throw new Error("Дата «Скрыть после» должна быть позже даты «Показать с»");
  return {
    title,
    body,
    level: levelRaw,
    audience: audienceRaw,
    linkUrl,
    linkLabel: linkUrl ? linkLabel : null,
    startsAt,
    endsAt,
    dismissible: bool(fd, "dismissible"),
    active: bool(fd, "active"),
  };
}

export async function adminSaveAnnouncement(fd: FormData) {
  const id = opt(fd, "id");
  // При ошибке редактирования остаёмся в режиме редактирования
  const back = id ? "/admin/announcements?edit=" + encodeURIComponent(id) : "/admin/announcements";
  return adminAct(
    back,
    async (admin) => {
      const data = readAnnouncementForm(fd);
      if (id) {
        const existing = await prisma.systemAnnouncement.findUnique({ where: { id } });
        if (!existing) throw new Error("Объявление не найдено");
        await prisma.systemAnnouncement.update({ where: { id }, data });
        await auditAdmin(admin, null, "admin.announcement.update", "systemAnnouncement", id, {
          title: data.title,
          level: data.level,
          audience: data.audience,
          active: data.active,
        });
        revalidateAdmin();
        revalidatePath("/", "layout");
        return "/admin/announcements";
      }
      const created = await prisma.systemAnnouncement.create({
        data: { ...data, createdByAdminEmail: admin.email },
      });
      await auditAdmin(admin, null, "admin.announcement.create", "systemAnnouncement", created.id, {
        title: data.title,
        level: data.level,
        audience: data.audience,
        active: data.active,
      });
      revalidateAdmin();
      revalidatePath("/", "layout");
      return "/admin/announcements";
    },
    { ok: id ? "Объявление обновлено" : "Объявление создано" , permission: "announcements.write" },
  );
}

export async function adminToggleAnnouncement(id: string) {
  return adminAct(
    "/admin/announcements",
    async (admin) => {
      const existing = await prisma.systemAnnouncement.findUnique({ where: { id } });
      if (!existing) throw new Error("Объявление не найдено");
      const next = !existing.active;
      await prisma.systemAnnouncement.update({ where: { id }, data: { active: next } });
      await auditAdmin(admin, null, next ? "admin.announcement.enable" : "admin.announcement.disable", "systemAnnouncement", id, {
        title: existing.title,
      });
      revalidateAdmin();
      revalidatePath("/", "layout");
    },
    { ok: "Статус объявления изменён" , permission: "announcements.write" },
  );
}

export async function adminDeleteAnnouncement(id: string) {
  return adminAct(
    "/admin/announcements",
    async (admin) => {
      const existing = await prisma.systemAnnouncement.findUnique({ where: { id } });
      if (!existing) throw new Error("Объявление не найдено");
      await prisma.systemAnnouncement.delete({ where: { id } });
      await auditAdmin(admin, null, "admin.announcement.delete", "systemAnnouncement", id, {
        title: existing.title,
      });
      revalidateAdmin();
      revalidatePath("/", "layout");
    },
    { ok: "Объявление удалено" , permission: "announcements.write" },
  );
}

// ───────────────────────── Telegram-алерты администратору ─────────────────────────

export async function adminSaveTelegramAlerts(fd: FormData) {
  return adminAct(
    "/admin/system",
    async (admin) => {
      const enabled = bool(fd, "enabled");
      const botToken = (fd.get("botToken") ?? "").toString().trim();
      const clearToken = bool(fd, "clearToken");
      const chatId = (fd.get("chatId") ?? "").toString().trim();
      const events = {
        newCompany: bool(fd, "event_newCompany"),
        passportUploaded: bool(fd, "event_passportUploaded"),
        newInvoicePaid: bool(fd, "event_newInvoicePaid"),
        blacklistHit: bool(fd, "event_blacklistHit"),
        systemError: bool(fd, "event_systemError"),
      };

      await saveTelegramAlertsConfig(
        { enabled, botToken, clearToken, chatId, events },
        admin.email,
      );

      await auditAdmin(admin, null, "admin.alerts.update", "platformSetting", "telegram_alerts", {
        enabled,
        chatId: chatId || "из env / пусто",
        tokenUpdated: Boolean(botToken) || clearToken,
      });
      revalidateAdmin();
    },
    { ok: "Настройки Telegram-алертов сохранены" , permission: "system.manage" },
  );
}

export async function adminSendTestTelegramAlert() {
  return adminAct(
    "/admin/system",
    async (admin) => {
      const res = await sendTestTelegramAlert(admin.email);
      if (!res.ok) throw new Error(res.error ?? "Не удалось отправить тестовое сообщение");
      await auditAdmin(admin, null, "admin.alerts.test", "platformSetting", "telegram_alerts", {
        ok: true,
      });
      revalidateAdmin();
    },
    { ok: "Тестовое сообщение отправлено в Telegram", permission: "system.manage" },
  );
}

// ───────────────────────── Арбитраж по сделкам Мурабаха ─────────────────────────

export async function adminOpenDealDispute(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/disputes");
  return adminAct(
    back,
    async (admin) => {
      const dealIdRaw = opt(fd, "dealId");
      const dealCodeRaw = opt(fd, "dealCode")?.trim().toUpperCase();
      const deal = dealIdRaw
        ? await prisma.p2pDeal.findUnique({ where: { id: dealIdRaw } })
        : dealCodeRaw
          ? await prisma.p2pDeal.findUnique({ where: { code: dealCodeRaw } })
          : null;
      if (!deal) throw new Error("Сделка Мурабаха не найдена. Проверьте код сделки (например, MS-...)");

      const reason = str(fd, "reason").trim();
      if (reason.length < 3) throw new Error("Укажите причину спора");

      const openedByRaw = opt(fd, "openedBy") ?? "Администратор";
      const openedBy =
        openedByRaw === "Администратор"
          ? "Администратор: " + admin.email
          : (DISPUTE_OPENED_BY_OPTIONS as readonly string[]).includes(openedByRaw)
            ? openedByRaw
            : "Администратор: " + admin.email;

      const freezeDeal = bool(fd, "freezeDeal");
      const adminNotes = opt(fd, "adminNotes");

      const dispute = await prisma.$transaction(async (tx) => {
        const created = await tx.dealDispute.create({
          data: {
            dealId: deal.id,
            status: "OPEN",
            reason,
            openedBy,
            adminNotes,
          },
        });
        if (freezeDeal) {
          await tx.p2pDeal.update({
            where: { id: deal.id },
            data: { frozen: true, frozenReason: reason.slice(0, 300) },
          });
        }
        return created;
      });

      await auditAdmin(admin, deal.selectedOrgId, "admin.dispute.open", "dealDispute", dispute.id, {
        dealId: deal.id,
        dealCode: deal.code,
        openedBy,
        reason,
        freezeDeal,
      });
      revalidateAdmin();
    },
    { ok: "Спор по сделке Мурабаха открыт", permission: "disputes.write" },
  );
}

export async function adminStartDisputeReview(disputeId: string) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id: disputeId },
        include: { deal: { select: { id: true, code: true, selectedOrgId: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      await prisma.dealDispute.update({
        where: { id: disputeId },
        data: { status: "IN_REVIEW" },
      });
      await auditAdmin(admin, dispute.deal.selectedOrgId, "admin.dispute.review", "dealDispute", disputeId, {
        dealId: dispute.deal.id,
        dealCode: dispute.deal.code,
      });
      revalidateAdmin();
    },
    { ok: "Спор взят в работу", permission: "disputes.write" },
  );
}

export async function adminUpdateDisputeNotes(disputeId: string, fd: FormData) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id: disputeId },
        include: { deal: { select: { id: true, code: true, selectedOrgId: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      const adminNotes = opt(fd, "adminNotes");
      await prisma.dealDispute.update({
        where: { id: disputeId },
        data: { adminNotes },
      });
      await auditAdmin(admin, dispute.deal.selectedOrgId, "admin.dispute.notes", "dealDispute", disputeId, {
        dealId: dispute.deal.id,
        dealCode: dispute.deal.code,
      });
      revalidateAdmin();
    },
    { ok: "Заметки арбитража сохранены", permission: "disputes.write" },
  );
}

export async function adminResolveDispute(disputeId: string, fd: FormData) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id: disputeId },
        include: { deal: { select: { id: true, code: true, selectedOrgId: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      const resolution = str(fd, "resolution").trim();
      if (resolution.length < 3) throw new Error("Укажите итоговое решение арбитража");
      const unfreeze = bool(fd, "unfreeze");

      await prisma.$transaction(async (tx) => {
        await tx.dealDispute.update({
          where: { id: disputeId },
          data: {
            status: "RESOLVED",
            resolution,
            resolvedByAdminEmail: admin.email,
            resolvedAt: new Date(),
          },
        });
        if (unfreeze) {
          await tx.p2pDeal.update({
            where: { id: dispute.deal.id },
            data: { frozen: false, frozenReason: null },
          });
        }
      });

      await auditAdmin(admin, dispute.deal.selectedOrgId, "admin.dispute.resolve", "dealDispute", disputeId, {
        dealId: dispute.deal.id,
        dealCode: dispute.deal.code,
        resolution,
        unfreeze,
      });
      revalidateAdmin();
    },
    { ok: "Решение по спору зафиксировано", permission: "disputes.write" },
  );
}

export async function adminRejectDispute(disputeId: string, fd: FormData) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id: disputeId },
        include: { deal: { select: { id: true, code: true, selectedOrgId: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      const resolution = str(fd, "resolution").trim();
      if (resolution.length < 3) throw new Error("Укажите причину отклонения спора");
      const unfreeze = bool(fd, "unfreeze");

      await prisma.$transaction(async (tx) => {
        await tx.dealDispute.update({
          where: { id: disputeId },
          data: {
            status: "REJECTED",
            resolution,
            resolvedByAdminEmail: admin.email,
            resolvedAt: new Date(),
          },
        });
        if (unfreeze) {
          await tx.p2pDeal.update({
            where: { id: dispute.deal.id },
            data: { frozen: false, frozenReason: null },
          });
        }
      });

      await auditAdmin(admin, dispute.deal.selectedOrgId, "admin.dispute.reject", "dealDispute", disputeId, {
        dealId: dispute.deal.id,
        dealCode: dispute.deal.code,
        resolution,
        unfreeze,
      });
      revalidateAdmin();
    },
    { ok: "Спор отклонён", permission: "disputes.write" },
  );
}

export async function adminToggleDealFreeze(dealId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/disputes");
  return adminAct(
    back,
    async (admin) => {
      const deal = await prisma.p2pDeal.findUnique({
        where: { id: dealId },
        select: { id: true, code: true, frozen: true, selectedOrgId: true },
      });
      if (!deal) throw new Error("Сделка не найдена");
      const nextFrozen = !deal.frozen;
      const reason = nextFrozen ? (opt(fd, "frozenReason") ?? "Заморожено арбитражем") : null;
      await prisma.p2pDeal.update({
        where: { id: dealId },
        data: { frozen: nextFrozen, frozenReason: reason },
      });
      await auditAdmin(
        admin,
        deal.selectedOrgId,
        nextFrozen ? "admin.deal.freeze" : "admin.deal.unfreeze",
        "p2pDeal",
        dealId,
        { dealCode: deal.code, frozen: nextFrozen, reason },
      );
      revalidateAdmin();
    },
    { ok: "Статус заморозки сделки обновлён", permission: "disputes.write" },
  );
}

// ───────────────────────── Режим поддержки («войти как компания») ─────────────────────────

export async function adminStartImpersonation(orgId: string) {
  const admin = await requireAdminPermission("impersonate");
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { id: true, name: true },
  });
  if (!org) {
    redirect("/admin/companies?err=" + encodeURIComponent("Компания не найдена"));
  }
  const activeUserCount = await prisma.user.count({ where: { orgId: org.id, active: true } });
  if (activeUserCount === 0) {
    redirect("/admin/companies/" + org.id + "?err=" + encodeURIComponent("В компании нет активных сотрудников для входа"));
  }
  const token = signImpersonationToken(
    {
      kind: "handoff",
      orgId: org.id,
      orgName: org.name,
      adminId: admin.id,
      adminEmail: admin.email,
    },
    IMPERSONATION_HANDOFF_TTL_MS,
  );
  redirect(buildImpersonationEnterUrl(token));
}

// ───────────────────────── Промокоды и партнёры ─────────────────────────

export async function adminCreatePromoCode(fd: FormData) {
  return adminAct(
    "/admin/promos",
    async (admin) => {
      const codeRaw = str(fd, "code");
      const typeRaw = str(fd, "type");
      const valueRaw = parseInt((fd.get("value") ?? "").toString().trim(), 10);
      const maxUsesStr = opt(fd, "maxUses");
      const maxUsesParsed = maxUsesStr ? parseInt(maxUsesStr, 10) : null;
      const partnerName = opt(fd, "partnerName")?.slice(0, 120) ?? null;
      const description = opt(fd, "description")?.slice(0, 300) ?? null;
      const expiresAt = optDate(fd, "expiresAt");

      const check = validatePromoCreateInput({
        code: codeRaw,
        type: typeRaw,
        value: valueRaw,
        maxUses: maxUsesParsed,
      });
      if (!check.ok) throw new Error(check.error);

      const exists = await prisma.promoCode.findUnique({ where: { code: check.code }, select: { id: true } });
      if (exists) throw new Error(`Промокод «${check.code}» уже существует`);

      const promo = await prisma.promoCode.create({
        data: {
          code: check.code,
          type: check.type,
          value: check.value,
          partnerName,
          description,
          maxUses: check.maxUses,
          expiresAt,
          active: true,
          createdByAdminEmail: admin.email,
        },
      });

      await auditAdmin(admin, null, "admin.promo.create", "promoCode", promo.id, {
        code: promo.code,
        type: promo.type,
        value: promo.value,
        partnerName: promo.partnerName,
        maxUses: promo.maxUses,
      });
      revalidateAdmin();
    },
    { ok: "Промокод создан", permission: "billing.write" },
  );
}

export async function adminTogglePromoCode(id: string) {
  return adminAct(
    "/admin/promos",
    async (admin) => {
      const promo = await prisma.promoCode.findUnique({ where: { id } });
      if (!promo) throw new Error("Промокод не найден");
      const nextActive = !promo.active;
      await prisma.promoCode.update({ where: { id }, data: { active: nextActive } });
      await auditAdmin(admin, null, "admin.promo.toggle", "promoCode", id, {
        code: promo.code,
        active: nextActive,
      });
      revalidateAdmin();
    },
    { ok: "Статус промокода обновлён", permission: "billing.write" },
  );
}

export async function adminDeletePromoCode(id: string) {
  return adminAct(
    "/admin/promos",
    async (admin) => {
      const promo = await prisma.promoCode.findUnique({ where: { id } });
      if (!promo) throw new Error("Промокод не найден");
      await prisma.promoCode.delete({ where: { id } });
      await auditAdmin(admin, null, "admin.promo.delete", "promoCode", id, {
        code: promo.code,
        usedCount: promo.usedCount,
      });
      revalidateAdmin();
    },
    { ok: "Промокод удалён", permission: "billing.write" },
  );
}

// ───────────────────────── Переключатели функций и режим техработ ─────────────────────────

export async function adminSaveFeatureFlags(fd: FormData) {
  return adminAct(
    "/admin/system#flags",
    async (admin) => {
      const registrationEnabled = bool(fd, "registrationEnabled");
      const exchangeEnabled = bool(fd, "exchangeEnabled");
      const meCabinetEnabled = bool(fd, "meCabinetEnabled");
      const maintenanceMode = bool(fd, "maintenanceMode");
      const maintenanceMessage = (fd.get("maintenanceMessage") ?? "").toString().trim();

      const saved = await saveFeatureFlags(
        {
          registrationEnabled,
          exchangeEnabled,
          meCabinetEnabled,
          maintenanceMode,
          maintenanceMessage,
        },
        admin.email,
      );

      await auditAdmin(admin, null, "admin.featureFlags.update", "platformSetting", "feature_flags", {
        registrationEnabled: saved.registrationEnabled,
        exchangeEnabled: saved.exchangeEnabled,
        meCabinetEnabled: saved.meCabinetEnabled,
        maintenanceMode: saved.maintenanceMode,
      });

      revalidateAdmin();
      revalidatePath("/");
      revalidatePath("/register");
      revalidatePath("/login");
      revalidatePath("/exchange");
      revalidatePath("/me", "layout");
    },
    { ok: "Настройки функций и режима техработ сохранены", permission: "system.manage" },
  );
}


// ───────────────────────── Ревизия и недостающие CRUD-действия ─────────────────────────

export async function adminUpdateInvoice(id: string, returnTo: string, fd: FormData) {
  const back = safeBack(returnTo, "/admin/billing?tab=invoices");
  return adminAct(
    back,
    async (admin) => {
      const inv = await prisma.subscriptionInvoice.findUnique({ where: { id } });
      if (!inv) throw new Error("Счёт не найден");
      if (inv.status !== "PENDING") {
        throw new Error("Редактировать можно только счета в статусе «Ожидает оплаты»");
      }
      const amountRub = Math.round(Number(fd.get("amountRub") ?? inv.amountRub));
      if (!Number.isFinite(amountRub) || amountRub < 0) {
        throw new Error("Некорректная сумма счёта");
      }
      const periodRaw = Number(fd.get("periodMonths") ?? inv.periodMonths);
      if (!Number.isFinite(periodRaw) || periodRaw < 1 || periodRaw > 36) {
        throw new Error("Срок счёта должен быть от 1 до 36 месяцев");
      }
      const periodMonths = Math.round(periodRaw);
      const dueAt = optDate(fd, "dueAt");
      const paymentMethod = opt(fd, "paymentMethod") ?? null;
      const comment = opt(fd, "comment") ?? null;

      await prisma.subscriptionInvoice.update({
        where: { id },
        data: { amountRub, periodMonths, dueAt, paymentMethod, comment },
      });

      await auditAdmin(admin, inv.orgId, "admin.invoice.update", "subscriptionInvoice", id, {
        number: inv.number,
        amountRub,
        periodMonths,
        paymentMethod,
      });
      revalidateAdmin();
    },
    { ok: "Счёт обновлён", permission: "billing.write" },
  );
}

export async function adminDeleteInvoice(id: string, returnTo: string) {
  const back = safeBack(returnTo, "/admin/billing?tab=invoices");
  return adminAct(
    back,
    async (admin) => {
      const inv = await prisma.subscriptionInvoice.findUnique({ where: { id } });
      if (!inv) throw new Error("Счёт не найден");
      if (inv.status === "PAID") {
        throw new Error("Оплаченный счёт нельзя удалить для сохранения финансовой отчётности");
      }
      await prisma.subscriptionInvoice.delete({ where: { id } });
      await auditAdmin(admin, inv.orgId, "admin.invoice.delete", "subscriptionInvoice", id, {
        number: inv.number,
        status: inv.status,
        amountRub: inv.amountRub,
      });
      revalidateAdmin();
    },
    { ok: "Счёт удалён", permission: "billing.write" },
  );
}

export async function adminUpdatePromoCode(id: string, fd: FormData) {
  return adminAct(
    "/admin/promos",
    async (admin) => {
      const promo = await prisma.promoCode.findUnique({ where: { id } });
      if (!promo) throw new Error("Промокод не найден");

      const value = Math.round(Number(fd.get("value") ?? promo.value));
      if (!Number.isFinite(value) || value <= 0) {
        throw new Error("Значение промокода должно быть больше 0");
      }
      if (promo.type === "DISCOUNT_PERCENT" && value > 100) {
        throw new Error("Процент скидки не может превышать 100%");
      }

      const rawMaxUses = (fd.get("maxUses") ?? "").toString().trim();
      let maxUses: number | null = null;
      if (rawMaxUses !== "") {
        const parsed = Math.round(Number(rawMaxUses));
        if (!Number.isFinite(parsed) || parsed < 1) {
          throw new Error("Лимит использований должен быть числом ≥ 1 или пустым");
        }
        maxUses = parsed;
      }

      const expiresAt = optDate(fd, "expiresAt");
      const partnerName = opt(fd, "partnerName") ?? null;
      const description = opt(fd, "description") ?? null;
      const active = bool(fd, "active");

      await prisma.promoCode.update({
        where: { id },
        data: { value, maxUses, expiresAt, partnerName, description, active },
      });

      await auditAdmin(admin, null, "admin.promo.update", "promoCode", id, {
        code: promo.code,
        value,
        maxUses,
        partnerName,
        active,
      });
      revalidateAdmin();
    },
    { ok: "Промокод обновлён", permission: "billing.write" },
  );
}

export async function adminReopenDispute(id: string) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id },
        include: { deal: { select: { code: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      if (dispute.status === "OPEN" || dispute.status === "IN_REVIEW") {
        throw new Error("Спор уже открыт");
      }
      await prisma.dealDispute.update({
        where: { id },
        data: {
          status: "IN_REVIEW",
          resolvedAt: null,
          resolvedByAdminEmail: null,
        },
      });
      await auditAdmin(admin, null, "admin.dispute.reopen", "dealDispute", id, {
        dealCode: dispute.deal.code,
        previousStatus: dispute.status,
      });
      revalidateAdmin();
    },
    { ok: "Спор возвращён в работу", permission: "disputes.write" },
  );
}

export async function adminDeleteDispute(id: string) {
  return adminAct(
    "/admin/disputes",
    async (admin) => {
      const dispute = await prisma.dealDispute.findUnique({
        where: { id },
        include: { deal: { select: { code: true } } },
      });
      if (!dispute) throw new Error("Спор не найден");
      await prisma.dealDispute.delete({ where: { id } });
      await auditAdmin(admin, null, "admin.dispute.delete", "dealDispute", id, {
        dealCode: dispute.deal.code,
        status: dispute.status,
      });
      revalidateAdmin();
    },
    { ok: "Спор удалён", permission: "disputes.write" },
  );
}

export async function adminUpdateAntifraudEntry(id: string, fd: FormData) {
  return adminAct(
    "/admin/verification?tab=blacklist",
    async (admin) => {
      const entry = await prisma.platformBlacklistEntry.findUnique({ where: { id } });
      if (!entry) throw new Error("Запись чёрного списка не найдена");
      const reason = str(fd, "reason");
      const active = bool(fd, "active");
      await prisma.platformBlacklistEntry.update({
        where: { id },
        data: { reason, active },
      });
      await auditAdmin(admin, null, "admin.antifraud.update", "platformBlacklistEntry", id, {
        type: entry.type,
        rawValue: entry.rawValue,
        active,
      });
      revalidateAdmin();
    },
    { ok: "Запись чёрного списка обновлена", permission: "verification" },
  );
}

export async function adminResetPlatformAdminTotp(id: string) {
  return adminAct(
    "/admin/users",
    async (admin) => {
      if (normalizeAdminRole(admin.role) !== "SUPERADMIN") {
        throw new Error("Сбрасывать 2FA может только Супер-админ");
      }
      if (admin.id === id) {
        throw new Error("Отключите свою 2FA в разделе «Система → Безопасность и 2FA»");
      }
      const target = await prisma.platformAdmin.findUnique({ where: { id } });
      if (!target) throw new Error("Администратор не найден");
      await prisma.platformAdmin.update({
        where: { id },
        data: { totpEnabled: false, totpSecret: null },
      });
      await auditAdmin(admin, null, "admin.platform_admin.reset_totp", "platformAdmin", id, {
        targetEmail: target.email,
      });
      revalidateAdmin();
    },
    { ok: "2FA администратора сброшена", permission: "users.manage" },
  );
}

const VALID_DEAL_STATUSES = new Set<string>(Object.keys(P2P_DEAL_STATUS_LABEL));

export async function adminUpdateDealStatus(id: string, fd: FormData) {
  return adminAct(
    "/admin/deals",
    async (admin) => {
      const deal = await prisma.p2pDeal.findUnique({ where: { id } });
      if (!deal) throw new Error("Сделка не найдена");
      const status = str(fd, "status") as P2pDealStatus;
      if (!VALID_DEAL_STATUSES.has(status)) {
        throw new Error("Неверный статус сделки");
      }
      const note = opt(fd, "note");
      await prisma.p2pDeal.update({
        where: { id },
        data: {
          status,
          ...(status === "CANCELLED" ? { cancelledBy: "admin", cancelReason: note ?? deal.cancelReason ?? "Изменено администратором" } : {}),
        },
      });
      await auditAdmin(admin, deal.selectedOrgId, "admin.deal.status", "p2pDeal", id, {
        code: deal.code,
        from: deal.status,
        to: status,
        note: note ?? undefined,
      });
      revalidateAdmin();
    },
    { ok: "Статус сделки обновлён", permission: "deals.write" },
  );
}

export async function adminDeleteP2pDeal(id: string) {
  return adminAct(
    "/admin/deals",
    async (admin) => {
      const deal = await prisma.p2pDeal.findUnique({ where: { id } });
      if (!deal) throw new Error("Сделка не найдена");
      await prisma.$transaction([
        prisma.p2pDeal.update({ where: { id }, data: { selectedOfferId: null } }),
        prisma.p2pDeal.delete({ where: { id } }),
      ]);
      await auditAdmin(admin, deal.selectedOrgId, "admin.deal.delete", "p2pDeal", id, {
        code: deal.code,
        itemName: deal.itemName,
        status: deal.status,
      });
      revalidateAdmin();
    },
    { ok: "Сделка Мурабаха удалена", permission: "deals.write" },
  );
}

export async function adminDeleteContract(id: string, returnTo: string) {
  const back = safeBack(returnTo, "/admin/contracts");
  return adminAct(
    back,
    async (admin) => {
      const c = await prisma.contract.findUnique({
        where: { id },
        include: { org: { select: { name: true, contractPrefix: true } } },
      });
      if (!c) throw new Error("Договор не найден");
      await prisma.contract.delete({ where: { id } });
      await auditAdmin(admin, c.orgId, "admin.contract.delete", "contract", id, {
        number: c.org.contractPrefix + c.number,
        orgName: c.org.name,
        productName: c.productName,
      });
      revalidateAdmin();
    },
    { ok: "Договор удалён", permission: "companies.delete" },
  );
}

// ───────────────────────── Сквозное управление операциями компаний ─────────────────────────

export async function adminCreateCashbox(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#cashboxes");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const name = str(fd, "name");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");
      const cb = await prisma.cashbox.create({ data: { orgId, name } });
      await auditAdmin(admin, orgId, "admin.cashbox.create", "cashbox", cb.id, { name, orgName: org.name });
      revalidateAdmin();
    },
    { ok: "Касса создана", permission: "companies.write" },
  );
}

export async function adminUpdateCashbox(id: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#cashboxes");
  return adminAct(
    back,
    async (admin) => {
      const cb = await prisma.cashbox.findUnique({ where: { id } });
      if (!cb) throw new Error("Касса не найдена");
      const name = str(fd, "name");
      const archived = bool(fd, "archived");
      await prisma.cashbox.update({ where: { id }, data: { name, archived } });
      await auditAdmin(admin, cb.orgId, "admin.cashbox.update", "cashbox", id, { name, archived });
      revalidateAdmin();
    },
    { ok: "Касса обновлена", permission: "companies.write" },
  );
}

export async function adminDeleteCashbox(id: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/finance#cashboxes");
  return adminAct(
    back,
    async (admin) => {
      const cb = await prisma.cashbox.findUnique({
        where: { id },
        include: { _count: { select: { payments: true, txs: true } } },
      });
      if (!cb) throw new Error("Касса не найдена");
      if (cb._count.payments > 0 || cb._count.txs > 0) {
        throw new Error("Нельзя удалить кассу с оплатами или операциями — переведите её в архив");
      }
      await prisma.cashbox.delete({ where: { id } });
      await auditAdmin(admin, cb.orgId, "admin.cashbox.delete", "cashbox", id, { name: cb.name });
      revalidateAdmin();
    },
    { ok: "Касса удалена", permission: "companies.delete" },
  );
}

export async function adminCreateInvestor(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#investors");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");
      const name = str(fd, "name");
      const phone = opt(fd, "phone");
      const profitShareBp = percent(fd, "profitShare");
      const notes = opt(fd, "notes");
      const inv = await prisma.investor.create({
        data: { orgId, name, phone, profitShareBp, notes },
      });
      await auditAdmin(admin, orgId, "admin.investor.create", "investor", inv.id, { name, profitShareBp, orgName: org.name });
      revalidateAdmin();
    },
    { ok: "Инвестор добавлен", permission: "companies.write" },
  );
}

export async function adminUpdateInvestor(id: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#investors");
  return adminAct(
    back,
    async (admin) => {
      const inv = await prisma.investor.findUnique({ where: { id } });
      if (!inv) throw new Error("Инвестор не найден");
      const name = str(fd, "name");
      const phone = opt(fd, "phone") ?? null;
      const profitShareBp = percent(fd, "profitShare");
      const paused = bool(fd, "paused");
      const archived = bool(fd, "archived");
      const notes = opt(fd, "notes") ?? null;
      await prisma.investor.update({
        where: { id },
        data: { name, phone, profitShareBp, paused, archived, notes },
      });
      await auditAdmin(admin, inv.orgId, "admin.investor.update", "investor", id, { name, profitShareBp, paused, archived });
      revalidateAdmin();
    },
    { ok: "Данные инвестора обновлены", permission: "companies.write" },
  );
}

export async function adminDeleteInvestor(id: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/finance#investors");
  return adminAct(
    back,
    async (admin) => {
      const inv = await prisma.investor.findUnique({
        where: { id },
        include: { _count: { select: { contracts: true, cashTxs: true, fundings: true } } },
      });
      if (!inv) throw new Error("Инвестор не найден");
      if (inv._count.contracts > 0 || inv._count.cashTxs > 0 || inv._count.fundings > 0) {
        throw new Error("У инвестора есть связанные договоры или операции — переведите его в архив");
      }
      await prisma.investor.delete({ where: { id } });
      await auditAdmin(admin, inv.orgId, "admin.investor.delete", "investor", id, { name: inv.name });
      revalidateAdmin();
    },
    { ok: "Инвестор удалён", permission: "companies.delete" },
  );
}

export async function adminCreateSupplier(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#suppliers");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");
      const name = str(fd, "name");
      const phone = opt(fd, "phone");
      const notes = opt(fd, "notes");
      const sup = await prisma.supplier.create({ data: { orgId, name, phone, notes } });
      await auditAdmin(admin, orgId, "admin.supplier.create", "supplier", sup.id, { name, orgName: org.name });
      revalidateAdmin();
    },
    { ok: "Поставщик добавлен", permission: "companies.write" },
  );
}

export async function adminUpdateSupplier(id: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#suppliers");
  return adminAct(
    back,
    async (admin) => {
      const sup = await prisma.supplier.findUnique({ where: { id } });
      if (!sup) throw new Error("Поставщик не найден");
      const name = str(fd, "name");
      const phone = opt(fd, "phone") ?? null;
      const notes = opt(fd, "notes") ?? null;
      const archived = bool(fd, "archived");
      await prisma.supplier.update({ where: { id }, data: { name, phone, notes, archived } });
      await auditAdmin(admin, sup.orgId, "admin.supplier.update", "supplier", id, { name, archived });
      revalidateAdmin();
    },
    { ok: "Поставщик обновлён", permission: "companies.write" },
  );
}

export async function adminDeleteSupplier(id: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/finance#suppliers");
  return adminAct(
    back,
    async (admin) => {
      const sup = await prisma.supplier.findUnique({
        where: { id },
        include: { _count: { select: { contracts: true, cashTxs: true } } },
      });
      if (!sup) throw new Error("Поставщик не найден");
      if (sup._count.contracts > 0 || sup._count.cashTxs > 0) {
        throw new Error("У поставщика есть связанные договоры или операции — переведите его в архив");
      }
      await prisma.supplier.delete({ where: { id } });
      await auditAdmin(admin, sup.orgId, "admin.supplier.delete", "supplier", id, { name: sup.name });
      revalidateAdmin();
    },
    { ok: "Поставщик удалён", permission: "companies.delete" },
  );
}

export async function adminCreateProduct(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#products");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");
      const name = str(fd, "name");
      const price = money(fd, "price");
      const purchasePrice = optMoney(fd, "purchasePrice") ?? 0;
      const sku = opt(fd, "sku");
      const description = opt(fd, "description");
      const inStorefront = bool(fd, "inStorefront");
      const active = bool(fd, "active");
      if (price <= 0) throw new Error("Цена товара должна быть больше нуля");
      if (purchasePrice < 0) throw new Error("Закупочная цена не может быть отрицательной");
      const product = await prisma.product.create({
        data: { orgId, name, price, purchasePrice, sku, description, inStorefront, active },
      });
      await auditAdmin(admin, orgId, "admin.product.create", "product", product.id, { name, price, orgName: org.name });
      revalidateAdmin();
    },
    { ok: "Товар добавлен", permission: "companies.write" },
  );
}

export async function adminUpdateProduct(id: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/finance#products");
  return adminAct(
    back,
    async (admin) => {
      const p = await prisma.product.findUnique({ where: { id } });
      if (!p) throw new Error("Товар не найден");
      const name = str(fd, "name");
      const price = money(fd, "price");
      const purchasePrice = optMoney(fd, "purchasePrice") ?? 0;
      const sku = opt(fd, "sku");
      const description = opt(fd, "description");
      const inStorefront = bool(fd, "inStorefront");
      const active = bool(fd, "active");
      if (price <= 0) throw new Error("Цена товара должна быть больше нуля");
      if (purchasePrice < 0) throw new Error("Закупочная цена не может быть отрицательной");
      await prisma.product.update({
        where: { id },
        data: { name, price, purchasePrice, sku, description, inStorefront, active },
      });
      await auditAdmin(admin, p.orgId, "admin.product.update", "product", id, { name, price, active });
      revalidateAdmin();
    },
    { ok: "Товар обновлён", permission: "companies.write" },
  );
}

export async function adminDeleteProduct(id: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/finance#products");
  return adminAct(
    back,
    async (admin) => {
      const p = await prisma.product.findUnique({ where: { id } });
      if (!p) throw new Error("Товар не найден");
      await prisma.product.delete({ where: { id } });
      await auditAdmin(admin, p.orgId, "admin.product.delete", "product", id, { name: p.name });
      revalidateAdmin();
    },
    { ok: "Товар удалён", permission: "companies.delete" },
  );
}

export async function adminCreateClient(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/clients");
  return adminAct(
    back,
    async (admin) => {
      const orgId = str(fd, "orgId");
      const org = await prisma.organization.findUnique({ where: { id: orgId }, select: { id: true, name: true } });
      if (!org) throw new Error("Компания не найдена");
      const fullName = str(fd, "fullName");
      const phone = normalizePhone(str(fd, "phone"));
      if (phone.length < 10) throw new Error("Укажите корректный номер телефона");
      const passport = opt(fd, "passport");
      const address = opt(fd, "address");
      const notes = opt(fd, "notes");
      const client = await prisma.client.create({
        data: { orgId, fullName, phone, passport, address, notes },
      });
      await auditAdmin(admin, orgId, "admin.client.create", "client", client.id, { fullName, phone, orgName: org.name });
      revalidateAdmin();
    },
    { ok: "Клиент добавлен", permission: "companies.write" },
  );
}

export async function adminUpdateClient(id: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/clients");
  return adminAct(
    back,
    async (admin) => {
      const client = await prisma.client.findUnique({ where: { id } });
      if (!client) throw new Error("Клиент не найден");
      const fullName = str(fd, "fullName");
      const phone = normalizePhone(str(fd, "phone"));
      if (phone.length < 10) throw new Error("Укажите корректный номер телефона");
      const passport = opt(fd, "passport") ?? null;
      const address = opt(fd, "address") ?? null;
      const notes = opt(fd, "notes") ?? null;
      await prisma.client.update({
        where: { id },
        data: { fullName, phone, passport, address, notes },
      });
      await auditAdmin(admin, client.orgId, "admin.client.update", "client", id, { fullName, phone });
      revalidateAdmin();
    },
    { ok: "Данные клиента обновлены", permission: "companies.write" },
  );
}

export async function adminToggleClientBlacklist(clientId: string, fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/clients");
  return adminAct(
    back,
    async (admin) => {
      const client = await prisma.client.findUnique({ where: { id: clientId } });
      if (!client) throw new Error("Клиент не найден");
      const normalized = normalizePhone(client.phone);
      const existing = await prisma.blacklistEntry.findFirst({
        where: { orgId: client.orgId, phone: normalized },
      });
      if (existing) {
        await prisma.blacklistEntry.deleteMany({
          where: { orgId: client.orgId, phone: normalized },
        });
        await auditAdmin(admin, client.orgId, "admin.client.unblacklist", "client", clientId, {
          fullName: client.fullName,
          phone: normalized,
        });
      } else {
        const reason = opt(fd, "reason") ?? "Добавлен администратором платформы";
        await prisma.blacklistEntry.create({
          data: {
            orgId: client.orgId,
            fullName: client.fullName,
            phone: normalized,
            passport: client.passport,
            reason,
          },
        });
        await auditAdmin(admin, client.orgId, "admin.client.blacklist", "client", clientId, {
          fullName: client.fullName,
          phone: normalized,
          reason,
        });
      }
      revalidateAdmin();
    },
    { ok: "Статус чёрного списка обновлён", permission: "companies.write" },
  );
}

export async function adminDeleteClient(id: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/clients");
  return adminAct(
    back,
    async (admin) => {
      const client = await prisma.client.findUnique({
        where: { id },
        include: { _count: { select: { contracts: true } } },
      });
      if (!client) throw new Error("Клиент не найден");
      if (client._count.contracts > 0) {
        throw new Error("Нельзя удалить клиента, у которого есть договоры (" + client._count.contracts + ")");
      }
      await prisma.client.delete({ where: { id } });
      await auditAdmin(admin, client.orgId, "admin.client.delete", "client", id, {
        fullName: client.fullName,
        phone: client.phone,
      });
      revalidateAdmin();
    },
    { ok: "Клиент удалён", permission: "companies.delete" },
  );
}

export async function adminCreatePayment(fd: FormData) {
  const back = safeBack(opt(fd, "returnTo"), "/admin/payments");
  return adminAct(
    back,
    async (admin) => {
      const contractId = str(fd, "contractId");
      const cashboxId = str(fd, "cashboxId");
      const amount = money(fd, "amount");
      const payDate = optDate(fd, "date") ?? todayDate();
      const note = opt(fd, "note");
      if (amount <= 0) throw new Error("Сумма оплаты должна быть больше нуля");

      const contract = await prisma.contract.findUnique({
        where: { id: contractId },
        include: { schedule: true, client: true, org: { select: { contractPrefix: true, name: true } } },
      });
      if (!contract) throw new Error("Договор не найден");
      if (contract.status !== "ACTIVE") throw new Error("Принять оплату можно только по активному договору");

      const cashbox = await prisma.cashbox.findFirst({
        where: { id: cashboxId, orgId: contract.orgId, archived: false },
      });
      if (!cashbox) throw new Error("Выбранная касса не принадлежит компании этого договора или находится в архиве");

      const remaining = overdueInfo(contract.schedule, todayDate()).remaining;
      if (amount > remaining) {
        throw new Error("Сумма превышает остаток по договору (" + formatRub(remaining) + ")");
      }

      const payment = await prisma.$transaction(async (tx) => {
        const pay = await tx.payment.create({
          data: {
            orgId: contract.orgId,
            contractId: contract.id,
            cashboxId: cashbox.id,
            userId: null,
            amount,
            date: payDate,
            note,
            kind: "REGULAR",
          },
        });
        await tx.cashTransaction.create({
          data: {
            orgId: contract.orgId,
            cashboxId: cashbox.id,
            type: "PAYMENT",
            amount,
            date: payDate,
            paymentId: pay.id,
            userId: null,
            note: "Оплата (админ) по договору №" + contract.org.contractPrefix + contract.number + " — " + contract.client.fullName,
          },
        });
        await recalcContract(tx, contract.id);
        return pay;
      });

      await auditAdmin(admin, contract.orgId, "admin.payment.create", "payment", payment.id, {
        contract: contract.org.contractPrefix + contract.number,
        orgName: contract.org.name,
        client: contract.client.fullName,
        amount,
      });
      revalidateAdmin();
    },
    { ok: "Оплата принята, график пересчитан", permission: "companies.write" },
  );
}

export async function adminDeletePayment(paymentId: string, returnTo?: string) {
  const back = safeBack(returnTo, "/admin/payments");
  return adminAct(
    back,
    async (admin) => {
      const pay = await prisma.payment.findUnique({
        where: { id: paymentId },
        include: { contract: { include: { org: { select: { contractPrefix: true, name: true } } } } },
      });
      if (!pay) throw new Error("Оплата не найдена");
      if (pay.contract.status === "CANCELLED") throw new Error("Нельзя удалить оплату по отменённому договору");

      await prisma.$transaction(async (tx) => {
        if (pay.kind === "EARLY_PAYOFF") {
          await tx.contract.update({
            where: { id: pay.contractId },
            data: { payoffDiscount: 0, closedAt: null, status: "ACTIVE" },
          });
        }
        await tx.payment.delete({ where: { id: pay.id } });
        await recalcContract(tx, pay.contractId);
      });

      await auditAdmin(admin, pay.orgId, "admin.payment.delete", "payment", pay.id, {
        contract: pay.contract.org.contractPrefix + pay.contract.number,
        orgName: pay.contract.org.name,
        amount: pay.amount,
        kind: pay.kind,
      });
      revalidateAdmin();
    },
    { ok: "Оплата удалена, баланс договора пересчитан", permission: "companies.delete" },
  );
}
