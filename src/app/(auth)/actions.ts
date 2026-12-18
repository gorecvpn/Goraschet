"use server";
import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { randomBytes } from "crypto";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { prisma } from "@/lib/db";
import { createSession, destroySession, hashPassword, verifyPassword, loginThrottle, loginFailed, loginOk } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { normalizePhone } from "@/lib/normalize";
import { errorMessage } from "@/lib/action";
import { assertNotBlacklisted } from "@/lib/antifraud";
import { sendAdminTelegramAlert } from "@/lib/telegramAlerts";
import { getFeatureFlags } from "@/lib/featureFlags";
import { redeemPromoForOrg, validatePromoCodeBeforeSignup } from "@/lib/promos";

function back(path: string, err: string): never {
  redirect(path + "?err=" + encodeURIComponent(err));
}

export async function loginAction(fd: FormData) {
  const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const password = (fd.get("password") ?? "").toString();
  const ip = (await headers()).get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const key = email + "|" + ip;
  if (loginThrottle(key)) back("/login", "Слишком много попыток. Попробуйте через 15 минут.");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.active || !(await verifyPassword(password, user.passwordHash))) {
    loginFailed(key);
    back("/login", "Неверный e-mail или пароль");
  }
  loginOk(key);
  await createSession(user.id);
  await audit({ id: user.id, orgId: user.orgId }, "user.login", "user", user.id, { ip });
  redirect("/dashboard");
}

export async function makeOrgCode(name: string) {
  const translit: Record<string, string> = { а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z", и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "h", ц: "c", ч: "ch", ш: "sh", щ: "sch", ы: "y", э: "e", ю: "yu", я: "ya" };
  const base = name.toLowerCase().split("").map((ch) => translit[ch] ?? ch).join("").replace(/[^a-z0-9]+/g, "").slice(0, 12);
  return (base || "shop") + "-" + randomBytes(2).toString("hex");
}

export async function registerAction(fd: FormData) {
  let okMsg = "Компания создана. Пробный период — " + (process.env.TRIAL_DAYS ?? 7) + " дней.";
  try {
    const flags = await getFeatureFlags();
    if (flags.maintenanceMode) throw new Error("Идут технические работы. Попробуйте позже.");
    if (process.env.REGISTRATION_OPEN === "false" || !flags.registrationEnabled) {
      throw new Error("Регистрация новых компаний временно приостановлена");
    }
    const company = (fd.get("company") ?? "").toString().trim();
    const name = (fd.get("name") ?? "").toString().trim();
    const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
    const phone = normalizePhone((fd.get("phone") ?? "").toString());
    const password = (fd.get("password") ?? "").toString();
    const blacklist = fd.get("blacklist") === "on";
    const promoCodeRaw = (fd.get("promoCode") ?? "").toString().trim();
    if (!company || !name) throw new Error("Укажите название компании и ваше имя");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Неверный e-mail");
    if (phone.length < 10) throw new Error("Неверный телефон");
    await assertNotBlacklisted({ phone, inn: (fd.get("inn") ?? "").toString() }, "Регистрация компании недоступна");
    if (password.length < 8) throw new Error("Пароль — не короче 8 символов");
    if (await prisma.user.findUnique({ where: { email } })) throw new Error("Пользователь с таким e-mail уже есть");
    if (promoCodeRaw) {
      await validatePromoCodeBeforeSignup(promoCodeRaw);
    }
    const trialDays = parseInt(process.env.TRIAL_DAYS ?? "7", 10) || 7;
    const passwordHash = await hashPassword(password);
    const code = await makeOrgCode(company);
    const user = await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: company, phone, email, code, blacklistEnabled: blacklist,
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
      const u = await tx.user.create({ data: { orgId: org.id, name, email, phone, passwordHash, role: "OWNER", canDelete: true, seeAllClients: true } });
      await tx.auditLog.create({ data: { orgId: org.id, userId: u.id, action: "org.register", entity: "organization", entityId: org.id } });
      return u;
    });
    if (promoCodeRaw) {
      const redeemed = await redeemPromoForOrg(promoCodeRaw, user.orgId);
      if (redeemed.bonusDays > 0) {
        okMsg = `Компания создана. Активирован промокод ${redeemed.code}: +${redeemed.bonusDays} бонусных дней триала!`;
      } else {
        okMsg = `Компания создана. Активирован промокод ${redeemed.code}.`;
      }
    }
    void sendAdminTelegramAlert("newCompany", { orgName: company, ownerName: name, email, phone }).catch(() => {});
    await createSession(user.id);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back("/register", errorMessage(e));
  }
  redirect("/dashboard?ok=" + encodeURIComponent(okMsg));
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
