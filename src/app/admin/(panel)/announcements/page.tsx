import Link from "next/link";
import { prisma } from "@/lib/db";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { hasAdminPermission } from "@/lib/adminRbac";
import { AdminForbidden } from "@/components/AdminForbidden";
import { Badge, Card, Empty, PageHeader, Stat } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { AnnouncementEditor, type AnnouncementFormValues } from "@/components/AnnouncementEditor";
import { formatDateTime } from "@/lib/dates";
import {
  ANNOUNCEMENT_AUDIENCE_LABEL,
  ANNOUNCEMENT_LEVEL_LABEL,
  ANNOUNCEMENT_STATUS_LABEL,
  announcementStatus,
  normalizeAudience,
  normalizeLevel,
  toMoscowDateTimeLocal,
  type AnnouncementStatus,
} from "@/lib/announcementsPure";
import {
  adminDeleteAnnouncement,
  adminSaveAnnouncement,
  adminToggleAnnouncement,
} from "../../actions";

export const metadata = { title: "Баннеры и уведомления" };

const STATUS_TONE: Record<AnnouncementStatus, "green" | "amber" | "slate" | "red"> = {
  active: "green",
  scheduled: "amber",
  finished: "slate",
  disabled: "red",
};

const LEVEL_TONE = { INFO: "blue", SUCCESS: "green", WARNING: "amber", DANGER: "red" } as const;

const EMPTY: AnnouncementFormValues = {
  id: "",
  title: "",
  body: "",
  level: "INFO",
  audience: "ALL",
  linkUrl: "",
  linkLabel: "",
  startsAt: "",
  endsAt: "",
  dismissible: true,
  active: true,
};

export default async function AdminAnnouncementsPage({
  searchParams,
}: {
  searchParams: Promise<{ edit?: string; ok?: string; err?: string }>;
}) {
  const admin = await requirePlatformAdmin();
  if (!hasAdminPermission(admin.role, "announcements.read")) {
    return <AdminForbidden role={admin.role} section="Системные баннеры" />;
  }
  const sp = await searchParams;
  const now = new Date();

  let rows: Awaited<ReturnType<typeof prisma.systemAnnouncement.findMany>> = [];
  let migrationMissing = false;
  try {
    rows = await prisma.systemAnnouncement.findMany({ orderBy: [{ createdAt: "desc" }], take: 500 });
  } catch {
    migrationMissing = true;
  }

  const withStatus = rows.map((r) => ({ ...r, status: announcementStatus(r, now) }));
  const activeNow = withStatus.filter((r) => r.status === "active").length;
  const scheduled = withStatus.filter((r) => r.status === "scheduled").length;
  const editing = sp.edit ? rows.find((r) => r.id === sp.edit) : undefined;

  const initial: AnnouncementFormValues = editing
    ? {
        id: editing.id,
        title: editing.title,
        body: editing.body,
        level: normalizeLevel(editing.level),
        audience: normalizeAudience(editing.audience),
        linkUrl: editing.linkUrl ?? "",
        linkLabel: editing.linkLabel ?? "",
        startsAt: toMoscowDateTimeLocal(editing.startsAt),
        endsAt: toMoscowDateTimeLocal(editing.endsAt),
        dismissible: editing.dismissible,
        active: editing.active,
      }
    : EMPTY;

  return (
    <div className="space-y-5">
      <Flash ok={sp.ok} err={sp.err} />
      <PageHeader
        title="Баннеры и уведомления"
        subtitle="Системные баннеры для кабинета компаний и кабинета физлиц /me на платформе ГораСчёт"
      />

      {migrationMissing && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-400/30 dark:bg-amber-950/40 dark:text-amber-100">
          Таблица системных объявлений ещё не создана. Примените миграцию базы данных (prisma migrate deploy).
        </div>
      )}

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Активных сейчас" value={activeNow} tone={activeNow ? "good" : "default"} />
        <Stat label="Запланировано" value={scheduled} tone={scheduled ? "warn" : "default"} />
        <Stat label="Всего объявлений" value={rows.length} />
      </div>

      <Card title={editing ? "Редактирование объявления" : "Новое объявление"}>
        <AnnouncementEditor
          key={editing?.id ?? "new"}
          action={adminSaveAnnouncement}
          initial={initial}
          cancelHref={editing ? "/admin/announcements" : undefined}
        />
      </Card>

      <Card title="Все объявления">
        {withStatus.length === 0 ? (
          <Empty>Объявлений пока нет.</Empty>
        ) : (
          <div className="space-y-3">
            {withStatus.map((r) => {
              const level = normalizeLevel(r.level);
              const audience = normalizeAudience(r.audience);
              return (
                <div
                  key={r.id}
                  className={
                    "rounded-2xl border p-4 " +
                    (editing?.id === r.id
                      ? "border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/30"
                      : "border-[#0f2d1e]/[0.08] dark:border-emerald-400/15")
                  }
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[#0d2118] dark:text-white">{r.title}</span>
                        <Badge tone={STATUS_TONE[r.status]}>{ANNOUNCEMENT_STATUS_LABEL[r.status]}</Badge>
                        <Badge tone={LEVEL_TONE[level]}>{ANNOUNCEMENT_LEVEL_LABEL[level]}</Badge>
                        <Badge tone="slate">{ANNOUNCEMENT_AUDIENCE_LABEL[audience]}</Badge>
                        {!r.dismissible && <Badge tone="slate">Без крестика</Badge>}
                      </div>
                      <div className="mt-1.5 whitespace-pre-line text-sm text-[#274436] dark:text-emerald-50/85">{r.body}</div>
                      <div className="muted mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                        {r.linkUrl && (
                          <span>
                            Кнопка: {r.linkLabel || "Подробнее"} → <span className="break-all">{r.linkUrl}</span>
                          </span>
                        )}
                        {r.startsAt && <span>С {formatDateTime(r.startsAt)}</span>}
                        {r.endsAt && <span>До {formatDateTime(r.endsAt)}</span>}
                        <span>Создано {formatDateTime(r.createdAt)}</span>
                        {r.createdByAdminEmail && <span>{r.createdByAdminEmail}</span>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <form action={adminToggleAnnouncement.bind(null, r.id)}>
                        <SubmitButton className="btn-sec btn-sm">{r.active ? "Выключить" : "Включить"}</SubmitButton>
                      </form>
                      <Link href={"/admin/announcements?edit=" + r.id + "#edit"} className="btn-sec btn-sm">
                        Изменить
                      </Link>
                      <form action={adminDeleteAnnouncement.bind(null, r.id)}>
                        <SubmitButton className="btn-danger btn-sm" confirm={"Удалить объявление «" + r.title + "»?"}>
                          Удалить
                        </SubmitButton>
                      </form>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
