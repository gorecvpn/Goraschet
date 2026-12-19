import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader, Card, Badge, Empty, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateTime } from "@/lib/dates";
import { ApiKeyCreator } from "./ApiKeyCreator";
import { addWebhook, deleteWebhook, revokeApiKey, sendTestWebhook } from "./actions";

export const metadata = { title: "API и вебхуки" };

export default async function DeveloperPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);

  const [keys, webhooks, deliveries] = await Promise.all([
    prisma.apiKey.findMany({ where: { orgId: u.orgId }, orderBy: { createdAt: "desc" } }),
    prisma.webhook.findMany({ where: { orgId: u.orgId }, orderBy: { createdAt: "desc" } }),
    prisma.webhookDelivery.findMany({
      where: { webhook: { orgId: u.orgId } },
      include: { webhook: { select: { url: true } } },
      orderBy: { createdAt: "desc" },
      take: 30,
    }),
  ]);

  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="API и вебхуки" subtitle="Ключи доступа и уведомления о событиях во внешние системы" />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="API-ключи">
          <ApiKeyCreator />
          <div className="mt-4">
            {keys.length === 0 ? (
              <Empty>Ключей пока нет</Empty>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                {keys.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-2 py-2.5 text-sm first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="font-medium">{k.name}</div>
                      <div className="muted text-xs">
                        <code>{k.prefix}…</code> · создан {formatDateTime(k.createdAt)}
                        {k.lastUsedAt ? " · использован " + formatDateTime(k.lastUsedAt) : ""}
                      </div>
                    </div>
                    {k.revokedAt ? (
                      <Badge tone="slate">отозван</Badge>
                    ) : (
                      <form action={revokeApiKey.bind(null, k.id)}>
                        <SubmitButton className="btn-sec btn-sm" confirm="Отозвать ключ?">Отозвать</SubmitButton>
                      </form>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <Card title="Вебхуки">
          <form action={addWebhook} className="flex flex-col gap-2 sm:flex-row">
            <input name="url" type="url" required placeholder="https://example.com/webhook" className="input flex-1" />
            <SubmitButton className="btn shrink-0">Добавить</SubmitButton>
          </form>
          <div className="mt-4">
            {webhooks.length === 0 ? (
              <Empty>Вебхуков пока нет</Empty>
            ) : (
              <ul className="divide-y divide-[#0f2d1e]/[0.07] dark:divide-emerald-400/10">
                {webhooks.map((w) => (
                  <li key={w.id} className="flex flex-col gap-2 py-3 text-sm first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="break-all font-medium">{w.url}</span>
                      <Badge tone={w.active ? "green" : "slate"}>{w.active ? "активен" : "выкл"}</Badge>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <form action={sendTestWebhook.bind(null, w.id)}>
                        <SubmitButton className="btn-sec btn-sm">Отправить тест</SubmitButton>
                      </form>
                      <form action={deleteWebhook.bind(null, w.id)}>
                        <SubmitButton className="btn-danger btn-sm" confirm="Удалить вебхук?">Удалить</SubmitButton>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>

      <Card title="Журнал доставок вебхуков" className="mt-4">
        {deliveries.length === 0 ? (
          <Empty>Событий пока нет. Создайте заявку или отправьте тест.</Empty>
        ) : (
          <ul className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
            {deliveries.map((d) => (
              <li key={d.id} className="flex items-start justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-xs font-medium">{d.event}</div>
                  <div className="muted truncate text-xs">{d.webhook.url}</div>
                  {d.error && <div className="text-xs text-rose-600 dark:text-rose-400">{d.error}</div>}
                </div>
                <div className="shrink-0 text-right">
                  <Badge tone={d.status === "DELIVERED" ? "green" : d.status === "FAILED" ? "red" : "amber"}>
                    {d.responseCode ? String(d.responseCode) : d.status}
                  </Badge>
                  <div className="muted mt-0.5 text-xs">{formatDateTime(d.createdAt)}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
