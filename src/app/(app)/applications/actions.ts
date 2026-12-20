"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { applicationScope } from "@/lib/access";
import { str, opt, money, optMoney, int, percent } from "@/lib/form";
import { createApplication, setApplicationStatus, clampTermMonths } from "@/lib/applications";
import type { ApplicationStatus } from "@prisma/client";

export async function createManualApplication(fd: FormData) {
  return act(
    "/applications/new",
    async (u) => {
      const markupRaw = opt(fd, "markupBp");
      const app = await createApplication(u.org, {
        source: "MANUAL",
        fullName: str(fd, "fullName"),
        phone: str(fd, "phone"),
        passport: opt(fd, "passport"),
        monthlyIncome: optMoney(fd, "monthlyIncome"),
        address: opt(fd, "address"),
        workplace: opt(fd, "workplace"),
        productName: str(fd, "productName"),
        price: money(fd, "price"),
        downPayment: optMoney(fd, "downPayment") ?? 0,
        termMonths: clampTermMonths(int(fd, "termMonths")),
        markupBp: markupRaw ? percent(fd, "markupBp") : null,
        note: opt(fd, "note"),
      });
      await audit(u, "settings.update", "application", app.id, { fullName: app.fullName, price: app.price });
      return "/applications/" + app.id + "?ok=" + encodeURIComponent("Заявка создана");
    },
    { roles: ["OWNER", "MANAGER"] },
  );
}

export async function changeApplicationStatus(id: string, status: ApplicationStatus, fd: FormData) {
  return act(
    "/applications/" + id,
    async (u) => {
      await prisma.application.findFirstOrThrow({ where: { id, ...applicationScope(u) } });
      await setApplicationStatus(u.orgId, id, status, opt(fd, "reason"));
    },
    { roles: ["OWNER", "MANAGER"], ok: "Статус обновлён" },
  );
}

export async function convertApplicationToContract(id: string) {
  let target = "/applications/" + id;
  await act(
    "/applications/" + id,
    async (u) => {
      const app = await prisma.application.findFirstOrThrow({ where: { id, ...applicationScope(u) } });
      if (app.status === "NEW" || app.status === "IN_REVIEW" || app.status === "NEEDS_INFO") {
        await setApplicationStatus(u.orgId, app.id, "APPROVED");
      }
      let client = await prisma.client.findFirst({ where: { orgId: u.orgId, phone: app.phone } });
      if (!client) {
        client = await prisma.client.create({
          data: {
            orgId: u.orgId,
            fullName: app.fullName,
            phone: app.phone,
            passport: app.passport,
            address: app.address,
            workplace: app.workplace,
            notes: app.note ? "Из заявки: " + app.note : "Создан из заявки",
            managerId: u.id,
          },
        });
        await audit(u, "client.create", "client", client.id, { fullName: client.fullName, fromApplication: app.id });
      }
      target = "/contracts/new?clientId=" + encodeURIComponent(client.id) + "&applicationId=" + encodeURIComponent(app.id);
    },
    { roles: ["OWNER", "MANAGER"] },
  );
  redirect(target);
}
