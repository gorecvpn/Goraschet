import { headers } from "next/headers";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { Badge, Card, PageHeader } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { CopyButton } from "@/components/CopyButton";
import { SubmitButton } from "@/components/SubmitButton";
import { StaffList, type StaffRow } from "@/components/lists/StaffList";
import { ROLE_LABEL } from "@/lib/access";
import { formatDate } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { createStaffInvite, createUser, revokeStaffInvite, updateUser } from "./actions";

export const metadata = { title: "Сотрудники" };

export default async function StaffPage({ searchParams }: { searchParams: Promise<{ ok?: string; err?: string }> }) {
  const sp = await searchParams;
  const u = await requireUser(["OWNER"]);
  const now = new Date();
  const [users, invites, hdrs] = await Promise.all([
    prisma.user.findMany({ where: { orgId: u.orgId }, orderBy: [{ active: "desc" }, { createdAt: "asc" }] }),
    prisma.staffInvite.findMany({
      where: { orgId: u.orgId, usedAt: null, revokedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: "desc" },
      take: 20,
    }),
    headers(),
  ]);

  const proto = hdrs.get("x-forwarded-proto") || "https";
  const host = hdrs.get("x-forwarded-host") || hdrs.get("host") || "";
  const origin = process.env.APP_URL?.replace(/\/+$/, "") || (host ? `${proto}://${host}` : "");

  const rows: StaffRow[] = users.map((x) => ({
    id: x.id,
    name: x.name,
    email: x.email,
    phone: x.phone ?? "",
    phoneFmt: x.phone ? formatPhone(x.phone) : "",
    role: x.role,
    roleLabel: ROLE_LABEL[x.role],
    seeAllClients: x.seeAllClients,
    canDelete: x.canDelete,
    monthlySalary: x.monthlySalary,
    active: x.active,
    isSelf: x.id === u.id,
  }));

  return (
    <div className="space-y-4">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Сотрудники и права"
        subtitle="Закупочные цены, прибыль и инвесторов видит только владелец."
        actions={
          <div className="flex flex-wrap gap-2">
            <Modal trigger="Пригласить по ссылке" title="Приглашение сотрудника" triggerClass="btn-sec">
              <form action={createStaffInvite} className="space-y-3">
                <p className="muted text-xs">
                  Создайте одноразовую ссылку — сотрудник сам введёт имя, e-mail и пароль, а система сразу добавит его в вашу компанию с выбранной ролью.
                </p>
                <label className="block">
                  <span className="label">Роль</span>
                  <select name="role" defaultValue="MANAGER" className="input">
                    <option value="MANAGER">Менеджер — оформляет договоры своих клиентов</option>
                    <option value="CASHIER">Кассир — принимает оплаты в своей кассе</option>
                    <option value="COLLECTOR">Взыскатель — звонит должникам, записывает обещания</option>
                    <option value="OWNER">Владелец — полный доступ</option>
                  </select>
                </label>
                <label className="block">
                  <span className="label">Срок действия ссылки</span>
                  <select name="expiresDays" defaultValue="7" className="input">
                    <option value="1">1 день</option>
                    <option value="3">3 дня</option>
                    <option value="7">7 дней</option>
                    <option value="14">14 дней</option>
                    <option value="30">30 дней</option>
                  </select>
                </label>
                <label className="block">
                  <span className="label">Пометка (для кого ссылка)</span>
                  <input name="note" maxLength={100} placeholder="Например: Новый менеджер в Грозном" className="input" />
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="seeAllClients" /> Видит всех клиентов (не только своих)
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="canDelete" /> Может удалять оплаты, клиентов и отменять договоры
                </label>
                <label className="block">
                  <span className="label">Оклад в месяц, ₽</span>
                  <input name="monthlySalary" inputMode="decimal" className="input" />
                </label>
                <SubmitButton className="btn w-full">Создать ссылку</SubmitButton>
              </form>
            </Modal>

            <Modal trigger="+ Сотрудник" title="Новый сотрудник">
              <form action={createUser} className="space-y-3">
                <input name="name" required placeholder="Имя" className="input" />
                <input name="email" type="email" required placeholder="E-mail (логин)" className="input" />
                <input name="phone" placeholder="Телефон" className="input" />
                <select name="role" defaultValue="MANAGER" className="input">
                  <option value="MANAGER">Менеджер — оформляет договоры своих клиентов</option>
                  <option value="CASHIER">Кассир — принимает оплаты в своей кассе</option>
                  <option value="COLLECTOR">Взыскатель — звонит должникам, записывает обещания, оплаты не принимает</option>
                  <option value="OWNER">Владелец — полный доступ</option>
                </select>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="seeAllClients" /> Видит всех клиентов (не только своих)</label>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="canDelete" /> Может удалять оплаты, клиентов и отменять договоры</label>
                <label className="block"><span className="label">Оклад в месяц, ₽</span><input name="monthlySalary" inputMode="decimal" className="input" /></label>
                <input name="password" type="password" minLength={8} required placeholder="Пароль (от 8 символов)" className="input" autoComplete="new-password" />
                <SubmitButton>Добавить</SubmitButton>
              </form>
            </Modal>
          </div>
        }
      />

      <StaffList rows={rows} updateUser={updateUser} />

      {invites.length > 0 && (
        <Card
          title="Активные ссылки-приглашения"
          actions={<Badge tone="green">{invites.length}</Badge>}
        >
          <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {invites.map((inv) => {
              const url = `${origin}/invite/${inv.token}`;
              return (
                <li key={inv.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone="green">{ROLE_LABEL[inv.role]}</Badge>
                      {inv.note && <span className="text-sm font-medium text-[#0d2118] dark:text-white">{inv.note}</span>}
                      <span className="muted text-xs">· до {formatDate(inv.expiresAt)}</span>
                    </div>
                    <code className="mt-1 block truncate rounded-lg bg-slate-100 px-2.5 py-1 text-xs text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {url}
                    </code>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <CopyButton text={url} label="Скопировать" />
                    <form action={revokeStaffInvite.bind(null, inv.id)}>
                      <SubmitButton className="btn-sec btn-sm" confirm="Отозвать это приглашение?">
                        Отозвать
                      </SubmitButton>
                    </form>
                  </div>
                </li>
              );
            })}
          </ul>
        </Card>
      )}
    </div>
  );
}
