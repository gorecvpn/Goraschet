import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat, Table } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { Modal } from "@/components/Modal";
import { SubmitButton } from "@/components/SubmitButton";
import { PassportVerificationInfo } from "@/components/PassportPhotoThumbs";
import { formatDate } from "@/lib/dates";
import { formatPublicId, formatRuPhone } from "@/lib/p2p";
import { normalizeVerificationStatus } from "@/lib/passport";
import {
  adminBlockPerson,
  adminDeletePerson,
  adminEditPerson,
  adminRejectPersonVerification,
  adminResetPersonPin,
  adminUnblockPerson,
  adminUnlockPersonPin,
  adminVerifyPerson,
} from "../../actions";

export const metadata = { title: "Физлица и паспорта" };

export default async function AdminPeoplePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; f?: string; filter?: string; ok?: string; err?: string }>;
}) {
  const sp = await searchParams;
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "people.read")) {
    return <AdminForbidden role={admin.role} section="Физлица и паспорта" />;
  }

  const q = (sp.q ?? "").trim();
  const f = (sp.f ?? sp.filter ?? "all").toLowerCase();
  const digits = q.replace(/\D/g, "");
  const now = new Date();

  const people = await prisma.personAccount.findMany({
    where: q
      ? {
          OR: [
            { phone: { contains: digits || q } },
            { publicId: { contains: digits || q } },
            { fullName: { contains: q, mode: "insensitive" } },
            { city: { contains: q, mode: "insensitive" } },
          ],
        }
      : {},
    include: {
      _count: { select: { buyDeals: true, sellDeals: true } },
      passportPhotos: { select: { side: true } },
    },
    orderBy: [{ updatedAt: "desc" }],
    take: 300,
  });

  const counts = {
    all: people.length,
    pending: people.filter((p) => normalizeVerificationStatus(p.verificationStatus) === "PENDING").length,
    verified: people.filter((p) => normalizeVerificationStatus(p.verificationStatus) === "VERIFIED").length,
    rejected: people.filter((p) => normalizeVerificationStatus(p.verificationStatus) === "REJECTED").length,
    blocked: people.filter((p) => Boolean(p.blockedAt)).length,
    locked: people.filter((p) => Boolean(p.pinLockedUntil && p.pinLockedUntil > now)).length,
  };

  const shown = people.filter((p) => {
    const vst = normalizeVerificationStatus(p.verificationStatus);
    const locked = Boolean(p.pinLockedUntil && p.pinLockedUntil > now);
    if (f === "pending") return vst === "PENDING";
    if (f === "verified") return vst === "VERIFIED";
    if (f === "rejected") return vst === "REJECTED";
    if (f === "blocked") return Boolean(p.blockedAt);
    if (f === "locked") return locked;
    return true;
  });

  const filters: [string, string, number][] = [
    ["all", "Все", counts.all],
    ["pending", "Ждут проверки паспорта", counts.pending],
    ["verified", "Верифицированы", counts.verified],
    ["rejected", "Отклонены", counts.rejected],
    ["blocked", "Заблокированы", counts.blocked],
    ["locked", "PIN заблокирован", counts.locked],
  ];

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />

      <PageHeader
        title="Физлица и верификация паспортов"
        subtitle="Участники сделок Мурабаха, проверка паспортов (данные и прописка), PIN и блокировки"
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/admin/export/people" className="btn-sec btn-sm">
              Скачать CSV
            </a>
            <form className="flex gap-2">
              {f !== "all" && <input type="hidden" name="f" value={f} />}
              <input name="q" defaultValue={q} placeholder="ФИО, телефон, ID, город..." className="input" />
              <button className="btn-sec">Найти</button>
            </form>
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Всего физлиц" value={counts.all} accent="mint" />
        <Stat
          label="Ждут проверки паспорта"
          value={counts.pending}
          tone={counts.pending > 0 ? "warn" : "good"}
          accent="peach"
        />
        <Stat label="Верифицировано" value={counts.verified} tone="good" accent="sky" />
        <Stat label="Заблокировано" value={counts.blocked} tone={counts.blocked > 0 ? "bad" : "default"} accent="lavender" />
      </div>

      <div className="flex flex-wrap gap-1.5">
        {filters.map(([k, label, cnt]) => (
          <Link
            key={k}
            href={"/admin/people?f=" + k + (q ? "&q=" + encodeURIComponent(q) : "")}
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
          <Empty>Физлица по выбранному фильтру не найдены</Empty>
        ) : (
          <Table>
            <thead>
              <tr>
                <th>Пользователь</th>
                <th>Паспорт и верификация</th>
                <th>Сделки и статус</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((p) => {
                const locked = Boolean(p.pinLockedUntil && p.pinLockedUntil > now);
                const sides = new Set(p.passportPhotos.map((x) => x.side));
                const hasMain = sides.has("MAIN");
                const hasReg = sides.has("REGISTRATION");
                const canVerify = hasMain && hasReg;
                const vst = normalizeVerificationStatus(p.verificationStatus);

                return (
                  <tr key={p.id}>
                    <td className="align-top">
                      <div className="font-semibold text-[#0f241b] dark:text-white">
                        {p.fullName || "Без имени"}
                      </div>
                      <div className="muted text-xs">
                        ID <span className="font-mono font-semibold">{formatPublicId(p.publicId)}</span> ·{" "}
                        {formatRuPhone(p.phone)}
                      </div>
                      <div className="muted text-xs">
                        {p.city || "Город не указан"} · создан {formatDate(p.createdAt)}
                      </div>
                      {p.adminNote && (
                        <div className="mt-1 rounded-xl bg-amber-50 px-2 py-1 text-[11px] text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                          Заметка: {p.adminNote}
                        </div>
                      )}
                    </td>
                    <td className="min-w-[240px] align-top">
                      <PassportVerificationInfo
                        personId={p.id}
                        status={p.verificationStatus}
                        verifiedAt={p.verifiedAt}
                        note={p.verificationNote}
                        sides={p.passportPhotos.map((x) => x.side)}
                        showThumbs
                      />
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {canVerify && vst !== "VERIFIED" && (
                          <form action={adminVerifyPerson.bind(null, p.id)}>
                            <SubmitButton className="btn btn-sm">Верифицировать</SubmitButton>
                          </form>
                        )}
                        {(hasMain || hasReg || vst !== "NONE") && vst !== "REJECTED" && (
                          <Modal trigger="Отклонить" title="Отклонить верификацию" triggerClass="btn-sec btn-sm">
                            <form action={adminRejectPersonVerification.bind(null, p.id)} className="space-y-3">
                              <input
                                name="verificationNote"
                                placeholder="Причина (например, размытое фото прописки)"
                                className="input"
                              />
                              <SubmitButton className="btn-danger w-full">Отклонить верификацию</SubmitButton>
                            </form>
                          </Modal>
                        )}
                      </div>
                    </td>
                    <td className="align-top text-xs">
                      <div>
                        Покупок: <b>{p._count.buyDeals}</b> · Продаж: <b>{p._count.sellDeals}</b>
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {p.blockedAt ? (
                          <Badge tone="red">Заблокирован</Badge>
                        ) : (
                          <Badge tone="green">Активен</Badge>
                        )}
                        {locked && <Badge tone="amber">PIN заблокирован</Badge>}
                        {p.mustResetPin && <Badge tone="blue">Ждёт смену PIN</Badge>}
                      </div>
                      {p.blockReason && <div className="muted mt-1 text-[11px]">{p.blockReason}</div>}
                    </td>
                    <td className="align-top text-right">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <Modal trigger="Профиль" title={"Профиль: " + (p.fullName || p.publicId)} triggerClass="btn-sec btn-sm">
                          <form action={adminEditPerson.bind(null, p.id)} className="space-y-3">
                            <label className="block text-xs">
                              <span className="muted">ФИО</span>
                              <input name="fullName" defaultValue={p.fullName ?? ""} className="input mt-1" />
                            </label>
                            <label className="block text-xs">
                              <span className="muted">Город</span>
                              <input name="city" defaultValue={p.city ?? ""} className="input mt-1" />
                            </label>
                            <label className="block text-xs">
                              <span className="muted">Заметка админа</span>
                              <textarea name="adminNote" defaultValue={p.adminNote ?? ""} rows={2} className="input mt-1" />
                            </label>
                            <SubmitButton className="btn w-full">Сохранить</SubmitButton>
                          </form>
                        </Modal>

                        {locked && (
                          <form action={adminUnlockPersonPin.bind(null, p.id)}>
                            <SubmitButton className="btn-sec btn-sm">Снять блок PIN</SubmitButton>
                          </form>
                        )}

                        <Modal trigger="PIN" title={"Сброс PIN: " + (p.fullName || p.publicId)} triggerClass="btn-sec btn-sm">
                          <form action={adminResetPersonPin.bind(null, p.id)} className="space-y-3">
                            <p className="muted text-xs">
                              Введите 6 цифр для временного PIN или оставьте пустым, чтобы потребовать сброс PIN при следующем входе.
                            </p>
                            <input
                              name="tempPin"
                              inputMode="numeric"
                              maxLength={6}
                              placeholder="6 цифр (необязательно)"
                              className="input"
                            />
                            <SubmitButton className="btn w-full">Применить</SubmitButton>
                          </form>
                        </Modal>

                        {p.blockedAt ? (
                          <form action={adminUnblockPerson.bind(null, p.id)}>
                            <SubmitButton className="btn-sec btn-sm">Разблокировать</SubmitButton>
                          </form>
                        ) : (
                          <Modal trigger="Блок" title="Заблокировать физлицо" triggerClass="btn-danger btn-sm">
                            <form action={adminBlockPerson.bind(null, p.id)} className="space-y-3">
                              <input name="blockReason" placeholder="Причина блокировки" className="input" />
                              <SubmitButton className="btn-danger w-full">Заблокировать</SubmitButton>
                            </form>
                          </Modal>
                        )}

                        {p._count.buyDeals === 0 && p._count.sellDeals === 0 && (
                          <Modal trigger="Удалить" title="Удалить физлицо" triggerClass="btn-danger btn-sm">
                            <form action={adminDeletePerson.bind(null, p.id)} className="space-y-3">
                              <p className="text-sm">
                                Удалить пользователя <b>{p.fullName || formatPublicId(p.publicId)}</b> ({formatRuPhone(p.phone)})? Это действие нельзя отменить.
                              </p>
                              <SubmitButton className="btn-danger w-full">Подтвердить удаление</SubmitButton>
                            </form>
                          </Modal>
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
