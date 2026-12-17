"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";

export async function hideOnboarding() {
  return act("/dashboard", async (u) => {
    await prisma.organization.update({ where: { id: u.orgId }, data: { onboardingHidden: true } });
  }, { roles: ["OWNER"], ok: "Чек-лист скрыт" });
}
