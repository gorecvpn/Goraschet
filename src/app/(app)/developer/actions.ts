"use server";
import { createHash, randomBytes } from "crypto";
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { act } from "@/lib/action";
import { audit } from "@/lib/audit";
import { str } from "@/lib/form";
import { deliver, newWebhookSecret } from "@/lib/webhooks";

export async function createApiKeyAction(name: string): Promise<{ token?: string; error?: string }> {
  try {
    const u = await requireUser(["OWNER"]);
    const clean = name.trim();
    if (!clean) return { error: "Укажите название ключа" };
    const raw = "gs_live_" + randomBytes(24).toString("base64url");
    const prefix = raw.slice(0, 14);
    const keyHash = createHash("sha256").update(raw).digest("hex");
    const created = await prisma.apiKey.create({
      data: {
        orgId: u.orgId,
        name: clean.slice(0, 100),
        prefix,
        keyHash,
        scopes: ["applications:read", "applications:write"],
      },
    });
    await audit(u, "settings.update", "apiKey", created.id, { name: created.name });
    revalidatePath("/developer");
    return { token: raw };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Не удалось создать ключ" };
  }
}

export async function revokeApiKey(id: string) {
  return act(
    "/developer",
    async (u) => {
      const key = await prisma.apiKey.findFirstOrThrow({ where: { id, orgId: u.orgId } });
      await prisma.apiKey.update({ where: { id: key.id }, data: { revokedAt: new Date() } });
      await audit(u, "settings.update", "apiKey", key.id, { revoked: true });
    },
    { roles: ["OWNER"], ok: "Ключ отозван" },
  );
}

export async function addWebhook(fd: FormData) {
  return act(
    "/developer",
    async (u) => {
      const url = str(fd, "url");
      let parsed: URL;
      try {
        parsed = new URL(url);
      } catch {
        throw new Error("Укажите корректный URL (https://...)");
      }
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
        throw new Error("Укажите корректный URL (https://...)");
      }
      const hook = await prisma.webhook.create({
        data: { orgId: u.orgId, url, secret: newWebhookSecret(), active: true },
      });
      await audit(u, "settings.update", "webhook", hook.id, { url });
    },
    { roles: ["OWNER"], ok: "Вебхук добавлен" },
  );
}

export async function deleteWebhook(id: string) {
  return act(
    "/developer",
    async (u) => {
      const hook = await prisma.webhook.findFirstOrThrow({ where: { id, orgId: u.orgId } });
      await prisma.webhook.delete({ where: { id: hook.id } });
    },
    { roles: ["OWNER"], ok: "Вебхук удалён" },
  );
}

export async function sendTestWebhook(id: string) {
  return act(
    "/developer",
    async (u) => {
      const hook = await prisma.webhook.findFirstOrThrow({ where: { id, orgId: u.orgId } });
      const delivery = await prisma.webhookDelivery.create({
        data: {
          webhookId: hook.id,
          event: "webhook.test",
          payload: {
            id: "evt_" + randomBytes(8).toString("hex"),
            type: "webhook.test",
            created_at: new Date().toISOString(),
            data: { organization: u.org.name, test: true },
          },
        },
      });
      await deliver(delivery.id);
    },
    { roles: ["OWNER"], ok: "Тестовое событие отправлено" },
  );
}
