"use server";
import { redirect } from "next/navigation";
import { randomBytes } from "crypto";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import { prisma } from "@/lib/db";
import { createSession, destroySession, hashPassword, verifyPassword, loginThrottle, loginFailed, loginOk } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { normalizePhone } from "@/lib/normalize";
import { errorMessage } from "@/lib/action";
import { clientIp } from "@/lib/ip";

function back(path: string, err: string): never {
  redirect(path + "?err=" + encodeURIComponent(err));
}

export async function loginAction(fd: FormData) {
  const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
  const password = (fd.get("password") ?? "").toString();
  const ip = await clientIp();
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
  try {
    if (process.env.REGISTRATION_OPEN === "false") {
      throw new Error("Регистрация новых компаний временно приостановлена");
    }
    const regKey = "register:" + (await clientIp());
    if (loginThrottle(regKey)) throw new Error("Слишком много попыток регистрации. Попробуйте через 15 минут.");
    loginFailed(regKey);
    const company = (fd.get("company") ?? "").toString().trim();
    const name = (fd.get("name") ?? "").toString().trim();
    const email = (fd.get("email") ?? "").toString().trim().toLowerCase();
    const phone = normalizePhone((fd.get("phone") ?? "").toString());
    const password = (fd.get("password") ?? "").toString();
    const blacklist = fd.get("blacklist") === "on";
    if (!company || !name) throw new Error("Укажите название компании и ваше имя");
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new Error("Неверный e-mail");
    if (phone.length < 10) throw new Error("Неверный телефон");
    if (password.length < 8) throw new Error("Пароль — не короче 8 символов");
    if (await prisma.user.findUnique({ where: { email } })) throw new Error("Пользователь с таким e-mail уже есть");
    const passwordHash = await hashPassword(password);
    const code = await makeOrgCode(company);
    const user = await prisma.$transaction(async (tx) => {
      const existingMaster = await tx.organization.findFirst({ where: { isMasterOrg: true }, select: { id: true } });
      const org = await tx.organization.create({
        data: {
          isMasterOrg: !existingMaster && !!process.env.MASTER_ORG_EMAIL && email === process.env.MASTER_ORG_EMAIL.trim().toLowerCase(),
          name: company,
          phone,
          email,
          code,
          blacklistEnabled: blacklist,
          subscriptionStatus: "ACTIVE",
          trialEndsAt: new Date(Date.now() + 3650 * 86400000),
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
      const u = await tx.user.create({
        data: { orgId: org.id, name, email, phone, passwordHash, role: "OWNER", canDelete: true, seeAllClients: true },
      });
      await tx.auditLog.create({ data: { orgId: org.id, userId: u.id, action: "org.register", entity: "organization", entityId: org.id } });
      return u;
    });
    await createSession(user.id);
  } catch (e) {
    if (isRedirectError(e)) throw e;
    back("/register", errorMessage(e));
  }
  redirect("/dashboard?ok=" + encodeURIComponent("Компания создана"));
}

export async function logoutAction() {
  await destroySession();
  redirect("/login");
}
