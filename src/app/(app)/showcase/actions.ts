"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { opt, bool } from "@/lib/form";

export async function saveStorefront(fd: FormData) {
  return act(
    "/showcase",
    async (u) => {
      await prisma.organization.update({
        where: { id: u.orgId },
        data: {
          storefrontEnabled: bool(fd, "storefrontEnabled"),
          storefrontTitle: opt(fd, "storefrontTitle"),
          storefrontText: opt(fd, "storefrontText"),
        },
      });
      await audit(u, "settings.update", "organization", u.orgId, { storefront: true });
    },
    { roles: ["OWNER", "MANAGER"], ok: "Витрина сохранена" },
  );
}

export async function rotateRequisite() {
  return act(
    "/showcase",
    async (u) => {
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: u.orgId } });
      if (org.requisites.length < 2) throw new Error("Добавьте минимум 2 реквизита в разделе «Напоминания»");
      const nextIndex = (org.requisitesIndex + 1) % org.requisites.length;
      await prisma.organization.update({
        where: { id: u.orgId },
        data: { requisitesIndex: nextIndex },
      });
    },
    { roles: ["OWNER", "MANAGER"], ok: "Активный реквизит переключён" },
  );
}
