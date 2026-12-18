import Link from "next/link";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { formatDate } from "@/lib/dates";
import { formatPublicId, formatRuPhone } from "@/lib/p2p";
import { VERIFICATION_LABEL, VERIFICATION_REJECT_PRESETS, VERIFICATION_TONE, normalizeVerificationStatus } from "@/lib/passport";
import { ANTIFRAUD_TYPE_LABEL, isAntifraudType, normalizeByType } from "@/lib/antifraudPure";
import {
  adminAddAntifraudEntry,
  adminDeleteAntifraudEntry,
  adminToggleAntifraudEntry,
  adminUpdateAntifraudEntry,
  adminVerificationApprove,
  adminVerificationBlacklist,
  adminVerificationReject,
} from "../../actions";

export const metadata = { title: "На проверке" };

/** Очередь: статус «На проверке» или ещё не проверенные физлица, загрузившие хотя бы одно фото паспорта. */
const PENDING_QUEUE_WHERE: Prisma.PersonAccountWhereInput = {
  OR: [
    { verificationStatus: "PENDING" },
    { verificationStatus: "NONE", passportPhotos: { some: {} } },
  ],
};

const chip =
  "cursor-pointer rounded-full border border-[#0f2d1e]/10 bg-white px-3 py-1 text-xs font-medium text-[#274436] transition hover:border-rose-300 hover:bg-rose-50 peer-checked:border-rose-500 peer-checked:bg-rose-100 peer-checked:text-rose-800 dark:border-emerald-400/15 dark:bg-[#0f1c16] dark:text-emerald-100 dark:peer-checked:bg-rose-900/40 dark:peer-checked:text-rose-200";

function PassportSide({ personId, side, label }: { personId: string; side: "main" | "registration"; label: string }) {
  const src = "/api/p2p/passport/" + personId + "/" + side;
  return (
    <div className="min-w-0">
      <Modal
        trigger={
          <img src={src} alt={"Паспорт: " + label.toLowerCase()} className="h-44 w-full rounded-xl object-contain sm:h-56" loading="lazy" />
        }
        title={"Паспорт — " + label}
        triggerClass="block w-full cursor-zoom-in overflow-hidden rounded-xl border border-[#0f2d1e]/10 bg-[#f4faf6] dark:border-emerald-400/10 dark:bg-[#0f1c16]"
      >
        <div className="space-y-3">
          <img src={src} alt={"Паспорт: " + label.toLowerCase()} className="max-h-[70vh] w-full object-contain" />
          <a href={src} target="_blank" rel="noopener noreferrer" className="btn-sec btn-sm">
            Открыть в новой вкладке ↗
          </a>
        </div>
      </Modal>
      <div className="muted mt-1 text-center text-xs">{label} · нажмите, чтобы увеличить</div>
    </div>
  );
}

export default async function AdminVerificationPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; f?: string; q?: string; type?: string; active?: string; ok?: string; err?: string }>;
}) {
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "verification")) {
    return <AdminForbidden role={admin.role} section="Очередь верификации и антифрод" />;
  }
  const sp = await searchParams;
  const tab = sp.tab === "blacklist" ? "blacklist" : "queue";
  const f = sp.f === "rejected" || sp.f === "verified" ? sp.f : "pending";

  const [pendingCount, verifiedCount, rejectedCount, blacklistActiveCount] = await Promise.all([
    prisma.personAccount.count({ where: PENDING_QUEUE_WHERE }),
    prisma.personAccount.count({ where: { verificationStatus: "VERIFIED" } }),
    prisma.personAccount.count({ where: { verificationStatus: "REJECTED" } }),
    prisma.platformBlacklistEntry.count({ where: { active: true } }),
  ]);

  const tabs: [string, string, number][] = [
    ["queue", "Очередь паспортов", pendingCount],
    ["blacklist", "Чёрный список (Антифрод)", blacklistActiveCount],
  ];

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="На проверке"
        subtitle="Очередь верификации паспортов физлиц и антифрод-чёрный список платформы ГораСчёт"
        actions={
          <a href="/api/admin/export/blacklist" className="btn-sec btn-sm">
            Скачать чёрный список CSV
          </a>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Ожидают проверки" value={pendingCount} tone={pendingCount ? "warn" : "default"} href="/admin/verification?tab=queue&f=pending" />
        <Stat label="Проверено" value={verifiedCount} tone="good" href="/admin/verification?tab=queue&f=verified" />
        <Stat label="Отклонено" value={rejectedCount} tone={rejectedCount ? "bad" : "default"} href="/admin/verification?tab=queue&f=rejected" />
        <Stat label="В чёрном списке" value={blacklistActiveCount} href="/admin/verification?tab=blacklist" hint="активных записей" />
      </div>

      <div className="flex flex-wrap gap-2">
        {tabs.map(([key, label, count]) => (
          <Link
            key={key}
            href={"/admin/verification?tab=" + key}
            className={
              "rounded-full px-4 py-2 text-sm font-semibold transition " +
              (tab === key
                ? "bg-[#0e3627] text-white shadow-sm dark:bg-emerald-500/30"
                : "border border-[#0f2d1e]/10 bg-white text-[#274436] hover:bg-[#f4faf6] dark:border-emerald-400/15 dark:bg-[#0f1c16] dark:text-emerald-100")
            }
          >
            {label}
            {count > 0 && <span className="ml-2 rounded-full bg-white/20 px-2 py-0.5 text-xs tabular-nums">{count}</span>}
          </Link>
        ))}
      </div>

      {tab === "queue" ? <QueueTab f={f} /> : <BlacklistTab q={(sp.q ?? "").trim()} type={sp.type ?? ""} active={sp.active ?? ""} />}
    </div>
  );
}

async function QueueTab({ f }: { f: "pending" | "rejected" | "verified" }) {
  const where: Prisma.PersonAccountWhereInput =
    f === "pending" ? PENDING_QUEUE_WHERE : { verificationStatus: f === "rejected" ? "REJECTED" : "VERIFIED" };
  const people = await prisma.personAccount.findMany({
    where,
    include: { passportPhotos: { select: { side: true, updatedAt: true } } },
    orderBy: f === "pending" ? [{ createdAt: "asc" }] : [{ updatedAt: "desc" }],
    take: 200,
  });
  if (f === "pending") {
    // Сначала те, кто ждёт дольше всех: по времени последней загрузки фото паспорта
    const ts = (p: (typeof people)[number]) =>
      p.passportPhotos.length ? Math.max(...p.passportPhotos.map((x) => x.updatedAt.getTime())) : p.updatedAt.getTime();
    people.sort((a, b) => ts(a) - ts(b));
  }

  const filters: ["pending" | "rejected" | "verified", string][] = [
    ["pending", "Ожидают проверки"],
    ["rejected", "Отклонённые"],
    ["verified", "Подтверждённые"],
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {filters.map(([key, label]) => (
          <Link
            key={key}
            href={"/admin/verification?tab=queue&f=" + key}
            className={
              "rounded-full px-3 py-1.5 text-xs font-semibold transition " +
              (f === key
                ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/25 dark:text-emerald-100"
                : "border border-[#0f2d1e]/10 text-[#567164] hover:bg-[#f4faf6] dark:border-emerald-400/15 dark:text-emerald-100/70")
            }
          >
            {label}
          </Link>
        ))}
      </div>

      {people.length === 0 ? (
        <Card>
          <Empty>{f === "pending" ? "Очередь пуста — все паспорта проверены." : "Записей нет."}</Empty>
        </Card>
      ) : (
        people.map((p) => {
          const st = normalizeVerificationStatus(p.verificationStatus);
          const sides = new Set(p.passportPhotos.map((x) => x.side));
          const both = sides.has("MAIN") && sides.has("REGISTRATION");
          const back = "/admin/verification?tab=queue&f=" + f;
          return (
            <Card key={p.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-bold text-[#0d2118] dark:text-white">{p.fullName || "Без имени"}</span>
                    <Badge tone={VERIFICATION_TONE[st]}>{VERIFICATION_LABEL[st]}</Badge>
                    {p.blockedAt && <Badge tone="red">Заблокирован</Badge>}
                  </div>
                  <div className="muted mt-1 text-xs">
                    ID {formatPublicId(p.publicId)} · Регистрация: {formatDate(p.createdAt)}
                  </div>
                </div>
                <Link href={"/admin/people?q=" + encodeURIComponent(p.phone)} className="btn-sec btn-sm">
                  Карточка физлица
                </Link>
              </div>

              <dl className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
                <div>
                  <dt className="muted text-xs">Телефон</dt>
                  <dd className="font-medium">{formatRuPhone(p.phone)}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">Город</dt>
                  <dd className="font-medium">{p.city || "—"}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">Паспорт</dt>
                  <dd className="font-medium">{p.passport || "—"}</dd>
                </div>
                <div>
                  <dt className="muted text-xs">Фото паспорта</dt>
                  <dd className="font-medium">{sides.size}/2</dd>
                </div>
              </dl>

              {st === "REJECTED" && p.verificationNote && (
                <div className="mt-2 text-xs text-rose-700 dark:text-rose-300">Причина отклонения: {p.verificationNote}</div>
              )}

              <div className="mt-4 grid grid-cols-2 gap-3">
                {sides.has("MAIN") ? (
                  <PassportSide personId={p.id} side="main" label="Главный разворот" />
                ) : (
                  <div className="muted flex h-44 items-center justify-center rounded-xl border border-dashed border-[#0f2d1e]/15 text-center text-xs sm:h-56 dark:border-emerald-400/15">
                    Главный разворот: не загружен
                  </div>
                )}
                {sides.has("REGISTRATION") ? (
                  <PassportSide personId={p.id} side="registration" label="Прописка" />
                ) : (
                  <div className="muted flex h-44 items-center justify-center rounded-xl border border-dashed border-[#0f2d1e]/15 text-center text-xs sm:h-56 dark:border-emerald-400/15">
                    Прописка: не загружена
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {st !== "VERIFIED" && (
                  <form action={adminVerificationApprove.bind(null, p.id)}>
                    <input type="hidden" name="back" value={back} />
                    <SubmitButton className="btn btn-sm" disabled={!both}>
                      Подтвердить
                    </SubmitButton>
                  </form>
                )}
                {st !== "REJECTED" && (
                  <Modal trigger="Отклонить" title="Отклонить верификацию паспорта" triggerClass="btn-sec btn-sm">
                    <form action={adminVerificationReject.bind(null, p.id)} className="space-y-3">
                      <input type="hidden" name="back" value={back} />
                      <div>
                        <div className="label">Готовая причина</div>
                        <div className="flex flex-wrap gap-2">
                          {VERIFICATION_REJECT_PRESETS.map((r) => (
                            <label key={r} className="inline-flex">
                              <input type="radio" name="presetReason" value={r} className="peer sr-only" />
                              <span className={chip}>{r}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                      <label className="block">
                        <span className="label">Своя причина / комментарий</span>
                        <textarea name="verificationNote" rows={2} maxLength={300} className="input" placeholder="Необязательно, если выбрана готовая причина" />
                      </label>
                      <SubmitButton className="btn-danger w-full">Отклонить</SubmitButton>
                    </form>
                  </Modal>
                )}
                <Modal trigger="В чёрный список" title="Внести в чёрный список платформы" triggerClass="btn-danger btn-sm">
                  <form action={adminVerificationBlacklist.bind(null, p.id)} className="space-y-3">
                    <input type="hidden" name="back" value={back} />
                    <p className="text-sm">
                      Телефон <b>{formatRuPhone(p.phone)}</b>
                      {p.passport ? (
                        <>
                          {" "}и паспорт <b>{p.passport}</b>
                        </>
                      ) : null}{" "}
                      будут добавлены в антифрод-чёрный список. Верификация будет отклонена, аккаунт заблокирован и сессии завершены.
                    </p>
                    <label className="block">
                      <span className="label">Причина</span>
                      <input name="reason" maxLength={300} className="input" placeholder="Например: поддельный паспорт" />
                    </label>
                    <SubmitButton className="btn-danger w-full">Внести в чёрный список</SubmitButton>
                  </form>
                </Modal>
                {!both && st !== "VERIFIED" && <span className="muted text-xs">Для подтверждения нужны оба фото паспорта.</span>}
              </div>
            </Card>
          );
        })
      )}
    </div>
  );
}

async function BlacklistTab({ q, type, active }: { q: string; type: string; active: string }) {
  const where: Prisma.PlatformBlacklistEntryWhereInput = {};
  if (isAntifraudType(type)) where.type = type;
  if (active === "1") where.active = true;
  if (active === "0") where.active = false;
  if (q) {
    const ors: Prisma.PlatformBlacklistEntryWhereInput[] = [
      { rawValue: { contains: q, mode: "insensitive" } },
      { reason: { contains: q, mode: "insensitive" } },
    ];
    for (const t of ["PHONE", "PASSPORT", "INN"] as const) {
      const n = normalizeByType(t, q);
      if (n.length >= 3) ors.push({ normalizedValue: { contains: n } });
    }
    where.OR = ors;
  }
  const entries = await prisma.platformBlacklistEntry.findMany({ where, orderBy: [{ createdAt: "desc" }], take: 500 });

  return (
    <div className="space-y-4">
      <Card title="Добавить в чёрный список">
        <form action={adminAddAntifraudEntry} className="grid gap-3 sm:grid-cols-[160px_1fr_2fr_auto] sm:items-end">
          <label className="block">
            <span className="label">Тип</span>
            <select name="type" className="input" defaultValue="PHONE">
              <option value="PHONE">Телефон</option>
              <option value="PASSPORT">Паспорт</option>
              <option value="INN">ИНН</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Значение</span>
            <input name="value" required maxLength={64} className="input" placeholder="+7 928 000-00-00 / 96 15 123456 / ИНН" />
          </label>
          <label className="block">
            <span className="label">Причина</span>
            <input name="reason" required maxLength={300} className="input" placeholder="Причина внесения" />
          </label>
          <SubmitButton className="btn">Добавить</SubmitButton>
        </form>
        <p className="muted mt-2 text-xs">
          Записи из этого списка блокируют регистрацию и вход физлиц, регистрацию компаний, добавление клиентов, заявки, договоры и сделки
          Мурабаха. Если такое значение уже есть, запись будет обновлена и снова включена.
        </p>
      </Card>

      <Card title="Записи чёрного списка">
        <form className="mb-4 flex flex-wrap gap-2">
          <input type="hidden" name="tab" value="blacklist" />
          <input name="q" defaultValue={q} placeholder="Поиск по значению или причине" className="input max-w-xs" />
          <select name="type" defaultValue={type} className="input max-w-[160px]">
            <option value="">Все типы</option>
            <option value="PHONE">Телефон</option>
            <option value="PASSPORT">Паспорт</option>
            <option value="INN">ИНН</option>
          </select>
          <select name="active" defaultValue={active} className="input max-w-[160px]">
            <option value="">Все статусы</option>
            <option value="1">Активные</option>
            <option value="0">Отключённые</option>
          </select>
          <button className="btn-sec btn-sm">Найти</button>
        </form>

        {entries.length === 0 ? (
          <Empty>Записей не найдено.</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Тип</th>
                <th>Значение</th>
                <th>Причина</th>
                <th>Статус</th>
                <th>Добавил</th>
                <th>Дата</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{isAntifraudType(e.type) ? ANTIFRAUD_TYPE_LABEL[e.type] : e.type}</td>
                  <td className="font-medium">
                    {e.rawValue}
                    {e.normalizedValue !== e.rawValue && <div className="muted text-xs">{e.normalizedValue}</div>}
                  </td>
                  <td>{e.reason}</td>
                  <td>{e.active ? <Badge tone="red">Активна</Badge> : <Badge tone="slate">Отключена</Badge>}</td>
                  <td className="text-xs">{e.createdByAdminEmail ?? "—"}</td>
                  <td className="whitespace-nowrap text-xs">{formatDate(e.createdAt)}</td>
                  <td>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Modal
                        trigger="Изменить"
                        title={"Редактировать запись · " + e.rawValue}
                        triggerClass="btn-sec btn-sm"
                      >
                        <form action={adminUpdateAntifraudEntry.bind(null, e.id)} className="space-y-3">
                          <label className="block text-xs">
                            <span className="muted">Причина блокировки *</span>
                            <textarea
                              name="reason"
                              required
                              rows={3}
                              defaultValue={e.reason}
                              className="input mt-1"
                            />
                          </label>
                          <label className="flex items-center gap-2 text-xs">
                            <input type="checkbox" name="active" defaultChecked={e.active} />
                            <span>Блокировка активна</span>
                          </label>
                          <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                        </form>
                      </Modal>
                      <form action={adminToggleAntifraudEntry.bind(null, e.id)}>
                        <SubmitButton className="btn-sec btn-sm">{e.active ? "Отключить" : "Включить"}</SubmitButton>
                      </form>
                      <form action={adminDeleteAntifraudEntry.bind(null, e.id)}>
                        <SubmitButton
                          className="btn-danger btn-sm"
                          confirm={"Удалить запись «" + e.rawValue + "» из чёрного списка?"}
                        >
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
  );
}
