import Link from "next/link";
import { prisma } from "@/lib/db";
import { getLockoutRemainingMinutes, requirePlatformAdmin } from "@/lib/adminAuth";
import { ADMIN_ROLES, ADMIN_ROLE_DESC, ADMIN_ROLE_LABEL, hasAdminPermission, normalizeAdminRole } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate, formatDateTime } from "@/lib/dates";
import { formatPhone } from "@/lib/normalize";
import { ROLE_LABEL } from "@/lib/access";
import {
  adminCreatePlatformAdmin,
  adminCreateUser,
  adminDeletePlatformAdmin,
  adminResetPlatformAdminTotp,
  adminDeleteUser,
  adminToggleUserActive,
  adminUnlockPlatformAdmin,
  adminUpdatePlatformAdmin,
  adminUpdateStaffUser,
} from "../../actions";

export const metadata = { title: "Пользователи и администраторы" };

export default async function AdminUsersPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; f?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const me = await requirePlatformAdmin();
  if (!hasAdminPermission(me.role, "users.manage")) {
    return <AdminForbidden role={me.role} section="Администраторы и пользователи" />;
  }

  const q = (sp.q ?? "").trim();
  const f = sp.f ?? "all";

  const [platformAdmins, orgs, users] = await Promise.all([
    prisma.platformAdmin.findMany({
      orderBy: [{ active: "desc" }, { createdAt: "asc" }],
    }),
    prisma.organization.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({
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
      orderBy: [{ createdAt: "desc" }],
      take: 300,
    }),
  ]);

  const activePlatformAdminsCount = platformAdmins.filter((a) => a.active).length;

  const counts = {
    all: users.length,
    owners: users.filter((u) => u.role === "OWNER").length,
    inactive: users.filter((u) => !u.active).length,
  };

  const shown = users.filter((u) => {
    if (f === "owners") return u.role === "OWNER";
    if (f === "inactive") return !u.active;
    return true;
  });

  return (
    <div className="space-y-6">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Администраторы и пользователи"
        subtitle="Отдельные аккаунты супер-админов платформы (PlatformAdmin) и сотрудники компаний"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/users" className="btn-sec btn-sm">
              Скачать CSV
            </a>
            <Modal trigger="+ Добавить админа" title="Новый администратор платформы" triggerClass="btn btn-sm">
              <form action={adminCreatePlatformAdmin} className="space-y-3">
                <p className="muted text-xs">
                  Отдельный аккаунт для входа в панель управления. Не связан с компаниями и обычными пользователями.
                </p>
                <label className="block text-xs">
                  <span className="muted">Имя *</span>
                  <input name="name" required className="input mt-1" />
                </label>
                <label className="block text-xs">
                  <span className="muted">E-mail *</span>
                  <input name="email" type="email" required className="input mt-1" />
                </label>
                <label className="block text-xs">
                  <span className="muted">Роль в панели администратора *</span>
                  <select name="role" defaultValue="SUPPORT" className="input mt-1">
                    {ADMIN_ROLES.map((r) => (
                      <option key={r} value={r}>
                        {ADMIN_ROLE_LABEL[r]} — {ADMIN_ROLE_DESC[r].slice(0, 65)}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block text-xs">
                  <span className="muted">Пароль (от 10 символов) *</span>
                  <input name="password" type="password" required minLength={10} placeholder="Минимум 10 символов" className="input mt-1" />
                </label>
                <SubmitButton className="btn w-full">Создать администратора</SubmitButton>
              </form>
            </Modal>
            <Modal trigger="+ Сотрудник компании" title="Новый сотрудник компании" triggerClass="btn-sec btn-sm">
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
                <SubmitButton className="btn w-full">Создать сотрудника</SubmitButton>
              </form>
            </Modal>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Администраторов платформы" value={platformAdmins.length} hint={"Активных: " + activePlatformAdminsCount} accent="sky" />
        <Stat label="Сотрудников компаний" value={counts.all} accent="mint" />
        <Stat label="Владельцев компаний" value={counts.owners} accent="lavender" />
        <Stat label="Отключённых сотрудников" value={counts.inactive} tone={counts.inactive > 0 ? "warn" : "default"} accent="peach" />
      </div>

      {/* PlatformAdmin section */}
      <Card
        title="Администраторы платформы (PlatformAdmin)"
        actions={
          <Link href="/admin/system#security" className="btn-sec btn-sm">
            Настроить 2FA и сессии
          </Link>
        }
      >
        {platformAdmins.length === 0 ? (
          <Empty>Администраторы платформы не найдены</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Администратор</th>
                <th>Статус</th>
                <th>2FA</th>
                <th>Последний вход</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {platformAdmins.map((adm) => {
                const isMe = adm.id === me.id;
                const lockMin = getLockoutRemainingMinutes(adm.lockedUntil);
                const isLastActive = adm.active && activePlatformAdminsCount <= 1;
                return (
                  <tr key={adm.id}>
                    <td>
                      <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[#0f241b] dark:text-white">
                        <span>{adm.name}</span>
                        <Badge tone={normalizeAdminRole(adm.role) === "SUPERADMIN" ? "green" : normalizeAdminRole(adm.role) === "MODERATOR" ? "amber" : normalizeAdminRole(adm.role) === "FINANCE" ? "blue" : "slate"}>
                          {ADMIN_ROLE_LABEL[normalizeAdminRole(adm.role)]}
                        </Badge>
                        {isMe && <Badge tone="slate">Вы</Badge>}
                      </div>
                      <div className="muted text-xs">{adm.email}</div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        <Badge tone={adm.active ? "green" : "red"}>{adm.active ? "Активен" : "Отключён"}</Badge>
                        {lockMin > 0 && <Badge tone="amber">Заблокирован ({lockMin} мин.)</Badge>}
                        {lockMin === 0 && adm.failedAttempts > 0 && (
                          <Badge tone="slate">Ошибок: {adm.failedAttempts}</Badge>
                        )}
                      </div>
                    </td>
                    <td>
                      <Badge tone={adm.totpEnabled ? "green" : "amber"}>
                        {adm.totpEnabled ? "2FA ✓" : "2FA выкл"}
                      </Badge>
                    </td>
                    <td className="muted text-xs tabular-nums">
                      {adm.lastLoginAt ? formatDateTime(adm.lastLoginAt) : "Не входил"}
                    </td>
                    <td className="text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {lockMin > 0 && (
                          <form action={adminUnlockPlatformAdmin.bind(null, adm.id)}>
                            <SubmitButton className="btn-sec btn-sm">Разблокировать</SubmitButton>
                          </form>
                        )}
                        {!isMe && adm.totpEnabled && normalizeAdminRole(me.role) === "SUPERADMIN" && (
                          <form action={adminResetPlatformAdminTotp.bind(null, adm.id)}>
                            <SubmitButton
                              className="btn-sec btn-sm text-amber-700 dark:text-amber-300"
                              confirm={"Сбросить 2FA для администратора " + adm.name + " (" + adm.email + ")?"}
                            >
                              Сбросить 2FA
                            </SubmitButton>
                          </form>
                        )}
                        <Modal trigger="Изм." title={"Администратор: " + adm.name} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdatePlatformAdmin.bind(null, adm.id)} className="space-y-3">
                            <label className="block text-xs">
                              <span className="muted">Имя *</span>
                              <input name="name" required defaultValue={adm.name} className="input mt-1" />
                            </label>
                            <label className="block text-xs">
                              <span className="muted">Роль администратора</span>
                              <select name="role" defaultValue={normalizeAdminRole(adm.role)} disabled={isMe} className="input mt-1">
                                {ADMIN_ROLES.map((r) => (
                                  <option key={r} value={r}>
                                    {ADMIN_ROLE_LABEL[r]}
                                  </option>
                                ))}
                              </select>
                              {isMe && <input type="hidden" name="role" value={normalizeAdminRole(adm.role)} />}
                            </label>
                            <label className="block text-xs">
                              <span className="muted">Новый пароль (необязательно, от 10 символов)</span>
                              <input name="newPassword" type="password" minLength={10} placeholder="Оставьте пустым, чтобы не менять" className="input mt-1" />
                            </label>
                            {!isMe && !isLastActive ? (
                              <label className="flex items-center gap-2 text-xs">
                                <input type="checkbox" name="active" defaultChecked={adm.active} /> Аккаунт активен
                              </label>
                            ) : (
                              <input type="hidden" name="active" value="on" />
                            )}
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>
                        {!isMe && !isLastActive && (
                          <form action={adminDeletePlatformAdmin.bind(null, adm.id)}>
                            <SubmitButton
                              className="btn-danger btn-sm"
                              confirm={"Удалить администратора платформы " + adm.name + " (" + adm.email + ")?"}
                            >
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

      {/* Company Users section */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5">
            {(
              [
                ["all", "Все сотрудники", counts.all],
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

          <form className="flex gap-2">
            {f !== "all" && <input type="hidden" name="f" value={f} />}
            <input name="q" defaultValue={q} placeholder="Имя, email, компания..." className="input" />
            <button className="btn-sec">Найти</button>
          </form>
        </div>

        <Card title="Сотрудники компаний">
          {shown.length === 0 ? (
            <Empty>Сотрудники не найдены</Empty>
          ) : (
            <Table>
              <thead>
                <tr>
                  <th>Пользователь</th>
                  <th>Компания</th>
                  <th>Роль</th>
                  <th>Создан</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {shown.map((usr) => (
                  <tr key={usr.id}>
                    <td>
                      <div className="font-semibold text-[#0f241b] dark:text-white">{usr.name}</div>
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
                      <Badge tone={usr.active ? "green" : "red"}>
                        {usr.active ? ROLE_LABEL[usr.role] : "Отключён"}
                      </Badge>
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
                            <label className="flex items-center gap-2 text-xs">
                              <input type="checkbox" name="active" defaultChecked={usr.active} /> Аккаунт активен
                            </label>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>

                        <form action={adminToggleUserActive.bind(null, usr.id, !usr.active)}>
                          <SubmitButton className={usr.active ? "btn-danger btn-sm" : "btn-sec btn-sm"}>
                            {usr.active ? "Откл." : "Вкл."}
                          </SubmitButton>
                        </form>

                        <form action={adminDeleteUser.bind(null, usr.id, "/admin/users")}>
                          <SubmitButton className="btn-danger btn-sm" confirm={"Удалить пользователя " + usr.name + " (" + usr.email + ")?"}>
                            Удалить
                          </SubmitButton>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </div>
  );
}
