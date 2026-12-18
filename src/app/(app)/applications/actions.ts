"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str, opt, money, optMoney, int, percent } from "@/lib/form";
import { createApplication, setApplicationStatus } from "@/lib/applications";
import type { ApplicationStatus } from "@prisma/client";
import { assertNotBlacklisted } from "@/lib/antifraud";

export async function createManualApplication(fd: FormData) {
  return act("/applications/new", async (u) => {
    const g = [1, 2].map((i) => ({ fullName: opt(fd, "g" + i + "_name") ?? "", phone: opt(fd, "g" + i + "_phone") ?? "", relation: opt(fd, "g" + i + "_relation") })).filter((x) => x.fullName && x.phone);
    const app = await createApplication(u.org, {
      source: "MANUAL", fullName: str(fd, "fullName"), phone: str(fd, "phone"), passport: opt(fd, "passport"), monthlyIncome: optMoney(fd, "monthlyIncome"),
      address: opt(fd, "address"), workplace: opt(fd, "workplace"), productName: str(fd, "productName"), price: money(fd, "price"), downPayment: money(fd, "downPayment"),
      termMonths: int(fd, "termMonths"), tariffId: opt(fd, "tariffId"), markupBp: opt(fd, "markupPercent") ? percent(fd, "markupPercent") : null, guarantors: g, note: opt(fd, "note"),
    });
    await audit(u, "contract.update", "application", app.id, { created: true });
    return "/applications/" + app.id;
  }, { roles: ["OWNER", "MANAGER"], ok: "Заявка создана" });
}

export async function changeStatus(id: string, to: ApplicationStatus, fd: FormData) {
  return act("/applications/" + id, async (u) => {
    await setApplicationStatus(u.orgId, id, to, opt(fd, "reason"));
    await audit(u, "contract.update", "application", id, { status: to });
  }, { roles: ["OWNER", "MANAGER"], ok: "Статус изменён" });
}

export async function toContract(id: string) {
  return act("/applications/" + id, async (u) => {
    const app = await prisma.application.findFirstOrThrow({ where: { id, orgId: u.orgId } });
    if (app.status === "CONTRACTED") throw new Error("Договор уже оформлен");
    if (app.status === "REJECTED" || app.status === "CANCELLED") throw new Error("Заявка закрыта");
    let client = await prisma.client.findFirst({ where: { orgId: u.orgId, phone: app.phone } });
    await assertNotBlacklisted({ phone: app.phone, passport: app.passport ?? client?.passport }, "Оформление по этой заявке недоступно");
    if (!client) {
      client = await prisma.client.create({ data: { orgId: u.orgId, fullName: app.fullName, phone: app.phone, passport: app.passport, address: app.address, workplace: app.workplace, managerId: u.role === "MANAGER" ? u.id : null, notes: "Из заявки (" + app.source.toLowerCase() + ")" } });
      await audit(u, "client.create", "client", client.id, { fromApplication: app.id });
    }
    return "/contracts/new?clientId=" + client.id + "&applicationId=" + app.id;
  }, { roles: ["OWNER", "MANAGER"], ok: "Проверьте условия и оформите договор" });
}
