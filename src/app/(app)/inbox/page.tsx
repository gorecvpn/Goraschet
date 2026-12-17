import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { inboxScope } from "@/lib/access";
import { PageHeader, Card, Empty, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDateTime } from "@/lib/dates";
import { formatPhone, waLink } from "@/lib/normalize";
import { appUrl } from "@/lib/url";
import { replyToClient, markRead } from "./actions";

export const metadata = { title: "Обращения" };

export default async function InboxPage({ searchParams }: { searchParams: Promise<{ tab?: string; client?: string; ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER", "MANAGER", "COLLECTOR"]);
  const msgs = await prisma.clientMessage.findMany({ where: { client: inboxScope(u) }, orderBy: { createdAt: "desc" }, take: 500, include: { client: true } });
  const threads = new Map<string, { client: (typeof msgs)[number]["client"]; last: (typeof msgs)[number]; unread: number }>();
  for (const m of msgs) {
    const t = threads.get(m.clientId) ?? { client: m.client, last: m, unread: 0 };
    if (m.fromClient && !m.readAt) t.unread++;
    threads.set(m.clientId, t);
  }
  const unreadOnly = sp.tab === "unread";
  const list = [...threads.values()].filter((t) => !unreadOnly || t.unread > 0);
  const open = sp.client ? await prisma.client.findFirst({ where: { id: sp.client, ...inboxScope(u) }, include: { messages: { orderBy: { createdAt: "asc" }, take: 200 } } }) : null;
  const users = open ? new Map((await prisma.user.findMany({ where: { orgId: u.orgId }, select: { id: true, name: true } })).map((x) => [x.id, x.name])) : new Map<string, string>();
  const totalUnread = [...threads.values()].reduce((a, t) => a + t.unread, 0);
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Обращения" subtitle="Клиенты пишут из личного кабинета, ответ появляется у них там же" />
      <div className="grid gap-4 lg:grid-cols-5">
        <Card className="lg:col-span-2">
          <div className="mb-2 flex gap-1 text-sm">
            {[["", "Все"], ["unread", "Новые " + (totalUnread || "")]].map(([k, l]) => <Link key={k} href={"/inbox" + (k ? "?tab=" + k : "")} className={"rounded-xl px-3 py-1.5 " + ((k === "unread") === unreadOnly ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l}</Link>)}
          </div>
          {list.length === 0 ? <Empty>{unreadOnly ? "Новых обращений нет" : "Обращений пока нет. Ссылку на кабинет можно отправить клиенту из его карточки."}</Empty> : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {list.map((t) => (
                <li key={t.client.id}>
                  <Link href={"/inbox?client=" + t.client.id + (unreadOnly ? "&tab=unread" : "")} className={"block rounded-xl px-2 py-2 text-sm transition hover:bg-slate-50 dark:hover:bg-slate-800 " + (open?.id === t.client.id ? "bg-brand-50 dark:bg-brand-900/30" : "")}>
                    <div className="flex items-center gap-2"><span className="truncate font-medium">{t.client.fullName}</span>{t.unread > 0 && <Badge tone="red">{t.unread}</Badge>}<span className="muted ml-auto text-xs">{formatDateTime(t.last.createdAt)}</span></div>
                    <div className="muted truncate text-xs">{t.last.fromClient ? "" : "Вы: "}{t.last.text}</div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="lg:col-span-3" title={open ? <Link href={"/clients/" + open.id} className="link">{open.fullName}</Link> : "Переписка"} actions={open && <span className="flex gap-2"><a href={"tel:+" + open.phone} className="btn-sec btn-sm">{formatPhone(open.phone)}</a><a href={waLink(open.phone, "")} target="_blank" rel="noreferrer" className="btn-sec btn-sm">WhatsApp</a></span>}>
          {!open ? <Empty>Выберите обращение слева</Empty> : (
            <>
              <ul className="mb-3 max-h-[28rem] space-y-2 overflow-y-auto">
                {open.messages.map((m) => (
                  <li key={m.id} className={"max-w-[85%] rounded-2xl px-3 py-2 text-sm " + (m.fromClient ? "bg-slate-100 dark:bg-slate-800" : "ml-auto bg-brand-600 text-white")}>
                    <div className="whitespace-pre-wrap">{m.text}</div>
                    <div className={"mt-0.5 text-[11px] " + (m.fromClient ? "muted" : "text-white/70")}>{formatDateTime(m.createdAt)}{!m.fromClient && m.userId ? " · " + (users.get(m.userId) ?? "") : ""}</div>
                  </li>
                ))}
              </ul>
              <form action={replyToClient.bind(null, open.id)} className="space-y-2">
                <textarea name="text" required rows={3} placeholder="Ответ клиенту — он увидит его в кабинете" className="input" />
                <div className="flex flex-wrap gap-2">
                  <SubmitButton>Ответить</SubmitButton>
                  {open.messages.some((m) => m.fromClient && !m.readAt) && <button formAction={markRead.bind(null, open.id)} className="btn-sec">Прочитано без ответа</button>}
                  <a href={waLink(open.phone, "Ответили вам в личном кабинете: " + appUrl("/c/" + open.publicToken))} target="_blank" rel="noreferrer" className="btn-sec">Сообщить в WhatsApp</a>
                </div>
              </form>
            </>
          )}
        </Card>
      </div>
    </div>
  );
}
