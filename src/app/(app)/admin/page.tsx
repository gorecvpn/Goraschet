import { prisma } from "@/lib/db";
import { requireSuperAdmin } from "@/lib/auth";
import { PageHeader, Card, Table, Badge } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { effectiveStatus, STATUS_LABEL, daysLeft } from "@/lib/subscription";
import { PLANS, getPlan } from "@/lib/plans";
import { formatDate, toISODate } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { updateSubscription } from "./actions";

export const metadata = { title: "Админ платформы" };

export default async function AdminPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string; q?: string }> }) {
  const sp = await searchParams;
  await requireSuperAdmin();
  const q = (sp.q ?? "").trim();
  const orgs = await prisma.organization.findMany({
    where: q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }, { phone: { contains: q } }] } : {},
    include: { _count: { select: { users: true, clients: true } }, contracts: { where: { status: "ACTIVE" }, select: { id: true } } },
    orderBy: { createdAt: "desc" }, take: 500,
  });
  return (
    <div>
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader title="Админ платформы" subtitle={"Организаций: " + orgs.length} actions={<form className="flex gap-2"><input name="q" defaultValue={q} placeholder="Название, e-mail, телефон" className="input" /><button className="btn-sec">Найти</button></form>} />
      <Card>
        <Table>
          <thead><tr><th>Организация</th><th>Создана</th><th>Статус</th><th>Тариф</th><th>Активных договоров</th><th>Сотрудников</th><th></th></tr></thead>
          <tbody>{orgs.map((o) => {
            const st = effectiveStatus(o);
            const plan = getPlan(o.plan);
            return (
              <tr key={o.id}>
                <td className="font-medium">{o.name}<div className="muted text-xs">{o.email} {o.phone ? "· " + formatPhone(o.phone) : ""}</div></td>
                <td>{formatDate(o.createdAt)}</td>
                <td><Badge tone={st === "ACTIVE" ? "green" : st === "TRIAL" ? "amber" : "red"}>{STATUS_LABEL[st]}</Badge>{daysLeft(o) !== null && <div className="muted text-xs">ещё {daysLeft(o)} дн.</div>}</td>
                <td>{plan.name}</td>
                <td>{o.contracts.length} / {plan.contracts}</td>
                <td>{o._count.users}</td>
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
