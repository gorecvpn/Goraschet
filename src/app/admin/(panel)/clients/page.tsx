import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, Money, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import {
  adminCreateClient,
  adminDeleteClient,
  adminToggleClientBlacklist,
  adminUpdateClient,
} from "../../actions";
import { formatDate, todayDate } from "@/lib/dates";
import { formatRub, overdueInfo } from "@/lib/money";
import { formatPhone, normalizePhone } from "@/lib/normalize";

export const metadata = { title: "Клиенты всех компаний" };

export default async function AdminClientsPage({
  searchParams,
}: {
  searchParams: Promise<{ orgId?: string; q?: string; status?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "entities.read")) {
    return <AdminForbidden role={admin.role} section="Клиенты" />;
  }

  const canWrite = hasAdminPermission(admin.role, "companies.write");
  const canDelete = hasAdminPermission(admin.role, "companies.delete");

  const orgId = (sp.orgId ?? "").trim();
  const q = (sp.q ?? "").trim();
  const status = sp.status === "active_debt" || sp.status === "blacklisted" ? sp.status : "all";
  const today = todayDate();

  const returnParams = new URLSearchParams();
  if (orgId) returnParams.set("orgId", orgId);
  if (q) returnParams.set("q", q);
  if (status !== "all") returnParams.set("status", status);
  const returnTo = "/admin/clients" + (returnParams.toString() ? "?" + returnParams.toString() : "");

  const where: Prisma.ClientWhereInput = {
    ...(orgId ? { orgId } : {}),
    ...(q
      ? {
          OR: [
            { fullName: { contains: q, mode: "insensitive" } },
            { phone: { contains: q.replace(/\D/g, "") || q, mode: "insensitive" } },
            { passport: { contains: q, mode: "insensitive" } },
            { address: { contains: q, mode: "insensitive" } },
            { org: { name: { contains: q, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [orgs, clients, blacklistEntries, totalClientsCount] = await Promise.all([
    prisma.organization.findMany({
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
    prisma.client.findMany({
      where,
      include: {
        org: { select: { id: true, name: true } },
        contracts: {
          select: {
            id: true,
            status: true,
            schedule: { select: { dueDate: true, amount: true, paidAmount: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 250,
    }),
    prisma.blacklistEntry.findMany({
      where: orgId ? { orgId } : undefined,
      select: { orgId: true, phone: true, reason: true },
    }),
    prisma.client.count({ where: orgId ? { orgId } : undefined }),
  ]);

  const blacklistMap = new Map<string, string>();
  for (const bl of blacklistEntries) {
    if (bl.phone) {
      blacklistMap.set(bl.orgId + ":" + normalizePhone(bl.phone), bl.reason);
    }
  }

  const enriched = clients.map((c) => {
    let activeContracts = 0;
    let remainingDebt = 0;
    let overdueAmount = 0;
    for (const ct of c.contracts) {
      if (ct.status === "ACTIVE") {
        activeContracts += 1;
        const info = overdueInfo(ct.schedule, today);
        remainingDebt += info.remaining;
        overdueAmount += info.overdueAmount;
      }
    }
    const blReason = blacklistMap.get(c.orgId + ":" + normalizePhone(c.phone)) ?? null;
    return {
      ...c,
      activeContracts,
      totalContracts: c.contracts.length,
      remainingDebt,
      overdueAmount,
      blacklisted: blReason !== null,
      blReason,
    };
  });

  const filtered = enriched.filter((c) => {
    if (status === "active_debt") return c.remainingDebt > 0;
    if (status === "blacklisted") return c.blacklisted;
    return true;
  });

  const withDebtCount = enriched.filter((c) => c.remainingDebt > 0).length;
  const blacklistedCount = enriched.filter((c) => c.blacklisted).length;
  const totalDebtSum = enriched.reduce((sum, c) => sum + c.remainingDebt, 0);
  const selectedOrgName = orgId ? orgs.find((o) => o.id === orgId)?.name : null;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Клиенты"
        subtitle={
          selectedOrgName
            ? "Клиентская база компании «" + selectedOrgName + "» · показано " + filtered.length
            : "Единая клиентская база всех компаний платформы · всего " + totalClientsCount
        }
        actions={
          canWrite ? (
            <Modal trigger="+ Добавить клиента" title="Новый клиент" triggerClass="btn btn-sm">
              <form action={adminCreateClient} className="space-y-3">
                <input type="hidden" name="returnTo" value={returnTo} />
                <div>
                  <label className="lbl">Компания</label>
                  <select name="orgId" className="inp" required defaultValue={orgId || orgs[0]?.id || ""}>
                    {orgs.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="lbl">ФИО клиента</label>
                  <input name="fullName" className="inp" required placeholder="Исмаилов Адам Мусаевич" />
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="lbl">Телефон</label>
                    <input name="phone" className="inp" required placeholder="+7 (928) 000-00-00" />
                  </div>
                  <div>
                    <label className="lbl">Паспорт (серия и номер)</label>
                    <input name="passport" className="inp" placeholder="96 15 123456" />
                  </div>
                </div>
                <div>
                  <label className="lbl">Город / адрес</label>
                  <input name="address" className="inp" placeholder="г. Грозный, пр. Путина, 10" />
                </div>
                <div>
                  <label className="lbl">Заметки</label>
                  <textarea name="notes" rows={2} className="inp" placeholder="Дополнительные сведения" />
                </div>
                <SubmitButton className="btn w-full">Создать клиента</SubmitButton>
              </form>
            </Modal>
          ) : undefined
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Клиентов в базе" value={totalClientsCount} hint={"В выборке: " + filtered.length} accent="mint" />
        <Stat label="С активным долгом" value={withDebtCount} hint="Есть действующие договоры" accent="sky" />
        <Stat label="Общий остаток долга" value={formatRub(totalDebtSum)} hint="По активным договорам" accent="lavender" />
        <Stat
          label="В чёрном списке"
          value={blacklistedCount}
          hint="По чёрным спискам компаний"
          tone={blacklistedCount > 0 ? "bad" : "good"}
        />
      </div>

      <Card>
        <form method="get" className="flex flex-wrap items-center gap-2">
          <select name="orgId" defaultValue={orgId} className="inp w-full sm:w-56">
            <option value="">Все компании</option>
            {orgs.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
          <input
            name="q"
            defaultValue={q}
            placeholder="Поиск: ФИО, телефон, паспорт, город..."
            className="inp min-w-[200px] flex-1"
          />
          <select name="status" defaultValue={status} className="inp w-full sm:w-48">
            <option value="all">Все статусы</option>
            <option value="active_debt">С активным долгом</option>
            <option value="blacklisted">В чёрном списке</option>
          </select>
          <button type="submit" className="btn btn-sm">
            Применить
          </button>
          {(orgId || q || status !== "all") && (
            <Link href="/admin/clients" className="btn-sec btn-sm">
              Сбросить
            </Link>
          )}
        </form>
      </Card>

      <Card title={"Список клиентов (" + filtered.length + ")"}>
        {filtered.length === 0 ? (
          <Empty>Клиентов по заданным параметрам не найдено.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Компания</th>
                <th>Клиент</th>
                <th>Телефон</th>
                <th>Договоры</th>
                <th className="text-right">Остаток долга</th>
                <th>Статус</th>
                <th className="text-right">Действия</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => (
                <tr key={c.id}>
                  <td>
                    <Link
                      href={"/admin/companies/" + c.org.id}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {c.org.name}
                    </Link>
                  </td>
                  <td>
                    <div className="font-semibold text-[#0d2118] dark:text-white">{c.fullName}</div>
                    <div className="muted text-xs">
                      {[c.address, c.passport ? "Паспорт: " + c.passport : null].filter(Boolean).join(" · ") ||
                        "Добавлен " + formatDate(c.createdAt)}
                    </div>
                  </td>
                  <td className="whitespace-nowrap tabular-nums">{formatPhone(c.phone)}</td>
                  <td className="whitespace-nowrap tabular-nums">
                    <Link
                      href={"/admin/contracts?orgId=" + c.org.id + "&q=" + encodeURIComponent(c.fullName)}
                      className="font-medium text-emerald-700 hover:underline dark:text-emerald-400"
                    >
                      {c.activeContracts} акт. / {c.totalContracts} всего
                    </Link>
                  </td>
                  <td className="whitespace-nowrap text-right tabular-nums">
                    <Money v={c.remainingDebt} className="font-semibold" />
                    {c.overdueAmount > 0 && (
                      <div className="text-xs font-medium text-rose-600 dark:text-rose-400">
                        Просрочено: {formatRub(c.overdueAmount)}
                      </div>
                    )}
                  </td>
                  <td>
                    {c.blacklisted ? (
                      <Badge tone="red">В ЧС</Badge>
                    ) : c.overdueAmount > 0 ? (
                      <Badge tone="amber">Просрочка</Badge>
                    ) : c.activeContracts > 0 ? (
                      <Badge tone="green">Активен</Badge>
                    ) : (
                      <Badge tone="slate">Без долга</Badge>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {canWrite && (
                        <Modal trigger="Изм." title={"Клиент: " + c.fullName} triggerClass="btn-sec btn-sm">
                          <form action={adminUpdateClient.bind(null, c.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <div>
                              <label className="lbl">ФИО</label>
                              <input name="fullName" className="inp" required defaultValue={c.fullName} />
                            </div>
                            <div className="grid gap-3 sm:grid-cols-2">
                              <div>
                                <label className="lbl">Телефон</label>
                                <input name="phone" className="inp" required defaultValue={c.phone} />
                              </div>
                              <div>
                                <label className="lbl">Паспорт</label>
                                <input name="passport" className="inp" defaultValue={c.passport ?? ""} />
                              </div>
                            </div>
                            <div>
                              <label className="lbl">Город / адрес</label>
                              <input
                                name="address"
                                className="inp"
                                defaultValue={c.address ?? ""}
                                placeholder="г. Грозный"
                              />
                            </div>
                            <div>
                              <label className="lbl">Заметки</label>
                              <textarea name="notes" rows={2} className="inp" defaultValue={c.notes ?? ""} />
                            </div>
                            <SubmitButton className="btn w-full">Сохранить изменения</SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canWrite && (
                        <Modal
                          trigger={c.blacklisted ? "Снять ЧС" : "В ЧС"}
                          title={c.blacklisted ? "Снять с чёрного списка" : "Добавить в чёрный список"}
                          triggerClass={c.blacklisted ? "btn-sec btn-sm" : "btn-sec btn-sm text-amber-700"}
                        >
                          <form action={adminToggleClientBlacklist.bind(null, c.id)} className="space-y-3">
                            <input type="hidden" name="returnTo" value={returnTo} />
                            {c.blacklisted ? (
                              <p className="text-sm">
                                Убрать клиента <b>{c.fullName}</b> ({formatPhone(c.phone)}) из чёрного списка компании{" "}
                                <b>{c.org.name}</b>?
                                {c.blReason ? " Текущая причина: «" + c.blReason + "»." : ""}
                              </p>
                            ) : (
                              <>
                                <p className="text-sm">
                                  Добавить клиента <b>{c.fullName}</b> в чёрный список компании <b>{c.org.name}</b>?
                                </p>
                                <div>
                                  <label className="lbl">Причина</label>
                                  <input
                                    name="reason"
                                    className="inp"
                                    required
                                    placeholder="Нарушение договорённостей / невыход на связь"
                                  />
                                </div>
                              </>
                            )}
                            <SubmitButton className={c.blacklisted ? "btn w-full" : "btn-danger w-full"}>
                              {c.blacklisted ? "Убрать из чёрного списка" : "Добавить в чёрный список"}
                            </SubmitButton>
                          </form>
                        </Modal>
                      )}
                      {canDelete && (
                        <Modal trigger="Удалить" title="Удалить клиента" triggerClass="btn-danger btn-sm">
                          <form action={adminDeleteClient.bind(null, c.id, returnTo)} className="space-y-3">
                            <p className="text-sm">
                              Удалить клиента <b>{c.fullName}</b> из компании <b>{c.org.name}</b>?
                            </p>
                            {c.totalContracts > 0 && (
                              <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                                У клиента есть договоры ({c.totalContracts}). Система защитит данные от удаления, пока
                                договоры не будут удалены.
                              </p>
                            )}
                            <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                          </form>
                        </Modal>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </div>
  );
}
