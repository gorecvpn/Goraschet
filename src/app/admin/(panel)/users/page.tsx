import Link from "next/link";
import { prisma } from "@/lib/db";
import { isSuperAdmin, requireSuperAdmin } from "@/lib/auth";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABEL } from "@/lib/access";
import { adminCreateUser, adminDeleteUser, adminToggleSuperAdmin, adminToggleUserActive, adminUpdateStaffUser } from "../../actions";

export const metadata = { title: "Пользователи" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const me = await requireSuperAdmin();

  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";
  const envSuperEmails = new Set(
    (process.env.SUPERADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );

  const orgs = await prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });

  const users = await prisma.user.findMany({
    where: q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { email: { contains: q, mode: "insensitive" } },
            { phone: { contains: q } },
            { org: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {},
    include: {
      org: { select: { id: true, name: true } },
    },
    orderBy: [{ isSuperAdmin: "desc" }, { createdAt: "desc" }],
    take: 300,
  });

  const counts = {
    all: users.length,
    super: users.filter((u) => isSuperAdmin(u)).length,
    owners: users.filter((u) => u.role === "OWNER").length,
    inactive: users.filter((u) => !u.active).length,
  };

  const shown = users.filter((u) => {
    if (f === "super") return isSuperAdmin(u);
    if (f === "owners") return u.role === "OWNER";
    if (f === "inactive") return !u.active;
    return true;
  });

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Пользователи системы"
        subtitle="Все аккаунты сотрудников компаний, роли и управление правами супер-админа"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/users" className="btn-sec btn-sm">
              Скачать CSV
            </a>
            <Modal trigger="+ Создать пользователя" title="Новый пользователь" triggerClass="btn btn-sm">
              <form action={adminCreateUser} className="space-y-3">
                <input type="hidden" name="returnTo" value="/admin/users" />
                <label className="block text-xs">
                  <span className="muted">Компания *</span>
                  <select name="orgId" required defaultValue="" className="input mt-1">
                    <option value="" disabled>
                      Выберите компанию
                    </option>
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="muted">Имя *</span>
                  <input name="name" required className="input mt-1" />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">E-mail *</span>
                    <input name="email" type="email" required className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Пароль *</span>
                    <input name="password" type="password" required minLength={6} placeholder="Минимум 6 символов" className="input mt-1" />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs">
                    <span className="muted">Телефон</span>
                    <input name="phone" className="input mt-1" />
                  </label>
                  <label className="text-xs">
                    <span className="muted">Роль в компании</span>
                    <select name="role" defaultValue="MANAGER" className="input mt-1">
                      <option value="OWNER">Владелец</option>
                      <option value="MANAGER">Менеджер</option>
                      <option value="CASHIER">Кассир</option>
                      <option value="COLLECTOR">Взыскатель</option>
                    </select>
                  </label>
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" name="isSuperAdmin" />
                  Права супер-администратора платформы
                </label>
                <SubmitButton className="btn w-full">Создать пользователя</SubmitButton>
              </form>
            </Modal>
            <form className="flex gap-2">
              {f !== "all" && <input type="hidden" name="f" value={f} />}
              <input name="q" defaultValue={q} placeholder="Имя, email, компания..." className="input" />
              <button className="btn-sec">Найти</button>
            </form>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего пользователей" value={counts.all} accent="mint" />
        <Stat label="Супер-админов" value={counts.super} accent="sky" />
        <Stat label="Владельцев компаний" value={counts.owners} accent="lavender" />
        <Stat label="Отключённых" value={counts.inactive} tone={counts.inactive > 0 ? "warn" : "default"} accent="peach" />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "Все", counts.all],
            ["super", "Супер-админы", counts.super],
            ["owners", "Владельцы", counts.owners],
            ["inactive", "Отключённые", counts.inactive],
          ] as const
        ).map(([k, label, cnt]) => (
          <Link
            key={k}
            href={"/admin/users?f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
            className={
              "rounded-full px-3.5 py-1.5 text-xs font-semibold transition " +
              (f === k
                ? "bg-[#0e3627] text-white dark:bg-emerald-500 dark:text-[#071a12]"
                : "bg-white/80 text-[#355245] hover:bg-white dark:bg-emerald-950/50 dark:text-emerald-200/80")
            }
          >
            {label} ({cnt})
          </Link>
        ))}
      </div>

      <Card>
        {shown.length === 0 ? (
          <Empty>Пользователи не найдены</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Пользователь</th>
                <th>Компания</th>
                <th>Роль и права</th>
                <th>Создан</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((usr) => {
                const isMe = usr.id === me.id;
                const envSuper = envSuperEmails.has(usr.email.toLowerCase());
                const effectiveSuper = isSuperAdmin(usr);
                return (
                  <tr key={usr.id}>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0f241b] dark:text-white">
                        <span>{usr.name}</span>
                        {isMe && <Badge tone="slate">Вы</Badge>}
                      </div>
                      <div className="muted text-xs">
                        {usr.email}
                        {usr.phone ? " · " + formatPhone(usr.phone) : ""}
                      </div>
                    </td>
                    <td>
                      <Link
                        href={"/admin/companies/" + usr.org.id}
                        className="text-xs font-semibold text-[#116b35] hover:underline dark:text-emerald-300"
                      >
                        {usr.org.name}
                      </Link>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={usr.active ? "green" : "red"}>
                          {usr.active ? ROLE_LABEL[usr.role] : "Отключён"}
                        </Badge>
                        {effectiveSuper && (
                          <Badge tone="blue">{envSuper ? "Супер-админ (ENV)" : "Супер-админ"}</Badge>
                        )}
                      </div>
                    </td>
                    <td className="muted text-xs">{formatDate(usr.createdAt)}</td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Modal trigger="Изм." title={"Пользователь: " + usr.name} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdateStaffUser.bind(null, usr.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value="/admin/users" />
                            <label className="block text-xs">
                              <span className="muted">Роль в компании</span>
                              <select name="role" defaultValue={usr.role} className="input mt-1">
                                <option value="OWNER">Владелец</option>
                                <option value="MANAGER">Менеджер</option>
                                <option value="CASHIER">Кассир</option>
                                <option value="COLLECTOR">Сборщик</option>
                              </select>
                            </label>
                            <label className="block text-xs">
                              <span className="muted">Новый пароль (необязательно)</span>
                              <input name="newPassword" type="password" placeholder="Минимум 6 символов" className="input mt-1" />
                            </label>
                            {!isMe && (
                              <label className="flex items-center gap-2 text-xs">
                                <input type="checkbox" name="active" defaultChecked={usr.active} /> Аккаунт активен
                              </label>
                            )}
                            {isMe && <input type="hidden" name="active" value="on" />}
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>

                        {!isMe && !envSuper && (
                          <form action={adminToggleSuperAdmin.bind(null, usr.id, !usr.isSuperAdmin)}>
                            <SubmitButton className={usr.isSuperAdmin ? "btn-sec btn-sm" : "btn btn-sm"}>
                              {usr.isSuperAdmin ? "Снять админа" : "Сделать админом"}
                            </SubmitButton>
                          </form>
                        )}

                        {!isMe && (
                          <form action={adminToggleUserActive.bind(null, usr.id, !usr.active)}>
                            <SubmitButton className={usr.active ? "btn-danger btn-sm" : "btn-sec btn-sm"}>
                              {usr.active ? "Откл." : "Вкл."}
                            </SubmitButton>
                          </form>
                        )}
                        {!isMe && (
                          <form action={adminDeleteUser.bind(null, usr.id, "/admin/users")}>
                            <SubmitButton className="btn-danger btn-sm" confirm={"Удалить пользователя " + usr.name + " (" + usr.email + ")?"}>
                              Удалить
                            </SubmitButton>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
