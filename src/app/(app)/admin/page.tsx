import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import Link from "next/link";
import { PageHeader, Card, Table, Badge, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { effectiveStatus, STATUS_LABEL, daysLeft } from "@/lib/subscription";
import { PLANS, getPlan } from "@/lib/plans";
import { formatDate, toISODate } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { updateSubscription } from "./actions";

export const metadata = { title: "Админ платформы" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; q?: string; f?: string }> }) {
  const sp = await searchParams;
  await requireSuperAdmin();
  const q = (sp.q ?? "").trim();
  const orgs = await prisma.organization.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {},
    include: { _count: { select: { users: true, clients: true, investors: true } }, contracts: { where: { status: "ACTIVE" }, select: { id: true } } },
    orderBy: { createdAt: "desc" }, take: 500,
  });
  const lastSeen = new Map((await prisma.auditLog.groupBy({ by: ["orgId"], _max: { createdAt: true }, where: { orgId: { in: orgs.map((o) => o.id) } } })).map((g) => [g.orgId, g._max.createdAt]));
  const withSt = orgs.map((o) => ({ o, st: effectiveStatus(o), left: daysLeft(o) }));
  const f = sp.f ?? "all";
  const shown = withSt.filter((x) => f === "all" ? true : f === "expiring" ? x.left !== null && x.left <= 5 && (x.st === "TRIAL" || x.st === "ACTIVE") : f === "trial" ? x.st === "TRIAL" : f === "active" ? x.st === "ACTIVE" : x.st === "EXPIRED" || x.st === "BLOCKED");
  const totalActive = orgs.reduce((a, o) => a + o.contracts.length, 0);
  const filters = [["all", "Все", withSt.length], ["expiring", "Заканчивается ≤5 дн.", withSt.filter((x) => x.left !== null && x.left <= 5 && (x.st === "TRIAL" || x.st === "ACTIVE")).length], ["trial", "Пробный", withSt.filter((x) => x.st === "TRIAL").length], ["active", "Оплачено", withSt.filter((x) => x.st === "ACTIVE").length], ["off", "Закончилась / блок", withSt.filter((x) => x.st === "EXPIRED" || x.st === "BLOCKED").length]] as const;
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Админ платформы" subtitle={"Организаций: " + orgs.length} actions={<form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Название, e-mail, телефон" className="input" /><button className="btn-sec">Найти</button></form>} />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Организаций" value={withSt.length} />
        <Stat label="Оплачено" value={withSt.filter((x) => x.st === "ACTIVE").length} tone="good" />
        <Stat label="На пробном" value={withSt.filter((x) => x.st === "TRIAL").length} />
        <Stat label="Активных договоров на платформе" value={totalActive} />
      </div>
      <div className="no-print mb-3 flex gap-1 overflow-x-auto">
        {filters.map(([k, l, n]) => <Link key={k} href={"/admin?f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")} className={"whitespace-nowrap rounded-xl px-3 py-1.5 text-sm " + (f === k ? "bg-brand-700 text-white" : "text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800")}>{l} <span className="opacity-70">{n}</span></Link>)}
      </div>
      <Card>
        <Table>
          <thead><tr><th>Организация</th><th>Создана</th><th>Статус</th><th>Тариф</th><th>Активных договоров</th><th>Сотр. / клиенты / инв.</th><th>Последняя активность</th><th></th></tr></thead>
          <tbody>{shown.map(({ o, st }) => {
            const plan = getPlan(o.plan);
            return (
              <tr key={o.id}>
                <td className="font-medium">{o.name}<div className="muted text-xs">{o.email} {o.phone ? "· " + formatPhone(o.phone) : ""}</div></td>
                <td>{formatDate(o.createdAt)}</td>
                <td><Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "amber" : "red"}>{STATUS_LABEL[st]}</Badge>{daysLeft(o) !== null && <div className="muted text-xs">ещё {daysLeft(o)} дн.</div>}</td>
                <td>{plan.name}</td>
                <td>{o.contracts.length} / {plan.contracts}</td>
                <td>{o._count.users} / {o._count.clients} / {o._count.investors}</td>
                <td className="muted text-xs">{lastSeen.get(o.id) ? formatDate(lastSeen.get(o.id)!) : "—"}</td>
                <td className="text-right">
                  <Modal trigger="Подписка" title={o.name} triggerClass="btn-sec btn-sm">
                    <form action={updateSubscription.bind(null, o.id)} className="space-y-3">
                      <label className="block"><span className="label">Статус</span><select name="status" defaultValue={o.subscriptionStatus} className="input">{Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
                      <label className="block"><span className="label">Тариф</span><select name="plan" defaultValue={o.plan} className="input">{Object.values(PLANS).map((p) => <option key={p.id} value={p.id}>{p.name} — {p.priceRub} ₽</option>)}</select></label>
                      <label className="block"><span className="label">Оплачено до</span><input type="date" name="paidUntil" defaultValue={o.paidUntil ? toISODate(o.paidUntil) : ""} className="input" /></label>
                      <label className="block"><span className="label">Пробный период до</span><input type="date" name="trialEndsAt" defaultValue={toISODate(o.trialEndsAt)} className="input" /></label>
                      <SubmitButton>Сохранить</SubmitButton>
                    </form>
                  </Modal>
                </td>
              </tr>
            );
          })}</tbody>
        </Table>
      </Card>
    </div>
  );
}
