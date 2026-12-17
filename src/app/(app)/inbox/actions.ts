"use server";
import { prisma } from "@/lib/db";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str } from "@/lib/form";
import { inboxScope } from "@/lib/access";

export async function replyToClient(clientId: string, fd: FormData) {
  return act("/inbox?client=" + clientId, async (u) => {
    const c = await prisma.client.findFirstOrThrow({ where: { id: clientId, ...inboxScope(u) } });
    const text = str(fd, "text").slice(0, 2000);
    await prisma.$transaction([
      prisma.clientMessage.create({ data: { orgId: u.orgId, clientId: c.id, fromClient: false, text, userId: u.id, readAt: new Date() } }),
      prisma.clientMessage.updateMany({ where: { clientId: c.id, fromClient: true, readAt: null }, data: { readAt: new Date() } }),
    ]);
    await audit(u, "message.reply", "client", c.id, {});
  }, { roles: ["OWNER", "MANAGER", "COLLECTOR"], ok: "Ответ виден клиенту в кабинете" });
}

export async function markRead(clientId: string) {
  return act("/inbox?client=" + clientId, async (u) => {
    const c = await prisma.client.findFirstOrThrow({ where: { id: clientId, ...inboxScope(u) } });
    await prisma.clientMessage.updateMany({ where: { clientId: c.id, fromClient: true, readAt: null }, data: { readAt: new Date() } });
  }, { roles: ["OWNER", "MANAGER", "COLLECTOR"], readonly: true, ok: "Отмечено прочитанным" });
}
