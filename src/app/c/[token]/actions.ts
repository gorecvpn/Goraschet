"use server";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { audit } from "@/lib/audit";

/** Обращение клиента из кабинета. Не больше 5 сообщений в час с одной ссылки — защита от спама. */
export async function sendClientMessage(token: string, fd: FormData) {
  const client = await prisma.client.findUnique({ where: { publicToken: token } });
  if (!client) redirect("/");
  const text = (fd.get("text") ?? "").toString().trim().slice(0, 1000);
  const back = "/c/" + token;
  if (!text) redirect(back + "?err=" + encodeURIComponent("Напишите сообщение") + "#msg");
  const recent = await prisma.clientMessage.count({ where: { clientId: client.id, fromClient: true, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
  if (recent >= 5) redirect(back + "?err=" + encodeURIComponent("Слишком много сообщений, попробуйте через час") + "#msg");
  const m = await prisma.clientMessage.create({ data: { orgId: client.orgId, clientId: client.id, fromClient: true, text } });
  await audit({ orgId: client.orgId, id: null }, "message.client", "client", client.id, { message: m.id });
  redirect(back + "?sent=1#msg");
}
