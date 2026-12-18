import "server-only";
import { prisma } from "./db";
import {
  isAnnouncementVisibleNow,
  matchesAudience,
  normalizeAudience,
  normalizeLevel,
  sanitizeAnnouncementLink,
  type AnnouncementAudience,
  type AnnouncementLevel,
  type AnnouncementSurface,
} from "./announcementsPure";

export * from "./announcementsPure";

/** Данные баннера, которые передаются в клиентский компонент SystemBanners. */
export type PublicAnnouncement = {
  id: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
  audience: AnnouncementAudience;
  dismissible: boolean;
  linkUrl: string | null;
  linkLabel: string | null;
  updatedAt: string;
};

/**
 * Активные сейчас объявления для кабинета компаний или кабинета /me.
 * Если миграция ещё не применена или БД недоступна — возвращает [], чтобы layout никогда не падал.
 */
export async function getActiveAnnouncements(surface: AnnouncementSurface): Promise<PublicAnnouncement[]> {
  try {
    const now = new Date();
    const rows = await prisma.systemAnnouncement.findMany({
      where: {
        active: true,
        audience: { in: ["ALL", surface] },
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
      orderBy: [{ createdAt: "desc" }],
      take: 20,
    });
    return rows
      .filter((r) => isAnnouncementVisibleNow(r, now) && matchesAudience(r.audience, surface))
      .map((r) => ({
        id: r.id,
        title: r.title,
        body: r.body,
        level: normalizeLevel(r.level),
        audience: normalizeAudience(r.audience),
        dismissible: r.dismissible,
        linkUrl: sanitizeAnnouncementLink(r.linkUrl),
        linkLabel: r.linkLabel,
        updatedAt: r.updatedAt.toISOString(),
      }));
  } catch (e) {
    console.error("[announcements] не удалось загрузить системные объявления", e);
    return [];
  }
}

/** Количество объявлений, показываемых прямо сейчас (для бейджа в меню админки). Безопасно при отсутствии таблицы. */
export async function countActiveAnnouncements(): Promise<number> {
  try {
    const now = new Date();
    return await prisma.systemAnnouncement.count({
      where: {
        active: true,
        AND: [
          { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
          { OR: [{ endsAt: null }, { endsAt: { gte: now } }] },
        ],
      },
    });
  } catch {
    return 0;
  }
}
