// Типы и настройки центра уведомлений (колокольчик в шапке).
// Храним пользовательские настройки и список прочитанных событий в localStorage,
// чтобы не требовать миграций БД и мгновенно синхронизировать шапку с /settings/notifications.

export type NotificationKind = "overdue" | "due_today" | "upcoming" | "application" | "payment";

export type NotificationTone = "rose" | "amber" | "emerald" | "sky";

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  title: string;
  subtitle: string;
  amount?: number;
  date: string;
  dateLabel: string;
  href: string;
  tone: NotificationTone;
}

export interface NotificationCounts {
  overdue: number;
  dueToday: number;
  upcoming: number;
  applications: number;
  payments: number;
  total: number;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  counts: NotificationCounts;
  orgReminderDaysBefore: number;
  canManageSettings: boolean;
}

export interface NotificationPrefs {
  overdue: boolean;
  dueToday: boolean;
  upcoming: boolean;
  upcomingDays: number;
  applications: boolean;
  payments: boolean;
  browserAlerts: boolean;
}

export const NOTIF_PREFS_EVENT = "goraschet-notif-prefs-changed";
export const NOTIF_READ_EVENT = "goraschet-notif-read-changed";

export function defaultNotificationPrefs(defaultUpcomingDays = 3): NotificationPrefs {
  const days = Math.min(7, Math.max(1, Math.round(defaultUpcomingDays || 3)));
  return {
    overdue: true,
    dueToday: true,
    upcoming: true,
    upcomingDays: days,
    applications: true,
    payments: true,
    browserAlerts: false,
  };
}

export function prefsStorageKey(orgId: string, userId: string): string {
  return `goraschet:notif-prefs:${orgId}:${userId}`;
}

export function readStorageKey(orgId: string, userId: string): string {
  return `goraschet:notif-read:${orgId}:${userId}`;
}

export function loadNotificationPrefs(orgId: string, userId: string, defaultUpcomingDays = 3): NotificationPrefs {
  const base = defaultNotificationPrefs(defaultUpcomingDays);
  if (typeof window === "undefined") return base;
  try {
    const raw = window.localStorage.getItem(prefsStorageKey(orgId, userId));
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    const days = typeof parsed.upcomingDays === "number" && Number.isFinite(parsed.upcomingDays)
      ? Math.min(7, Math.max(1, Math.round(parsed.upcomingDays)))
      : base.upcomingDays;
    return {
      overdue: typeof parsed.overdue === "boolean" ? parsed.overdue : base.overdue,
      dueToday: typeof parsed.dueToday === "boolean" ? parsed.dueToday : base.dueToday,
      upcoming: typeof parsed.upcoming === "boolean" ? parsed.upcoming : base.upcoming,
      upcomingDays: days,
      applications: typeof parsed.applications === "boolean" ? parsed.applications : base.applications,
      payments: typeof parsed.payments === "boolean" ? parsed.payments : base.payments,
      browserAlerts: typeof parsed.browserAlerts === "boolean" ? parsed.browserAlerts : base.browserAlerts,
    };
  } catch {
    return base;
  }
}

export function saveNotificationPrefs(orgId: string, userId: string, prefs: NotificationPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(prefsStorageKey(orgId, userId), JSON.stringify(prefs));
    window.dispatchEvent(new Event(NOTIF_PREFS_EVENT));
  } catch {
    // ignore storage quota errors
  }
}

export function loadReadIds(orgId: string, userId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(readStorageKey(orgId, userId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return new Set();
    return new Set(arr.filter((x): x is string => typeof x === "string"));
  } catch {
    return new Set();
  }
}

export function saveReadIds(orgId: string, userId: string, ids: Set<string>): void {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(ids);
    const trimmed = arr.length > 300 ? arr.slice(arr.length - 300) : arr;
    window.localStorage.setItem(readStorageKey(orgId, userId), JSON.stringify(trimmed));
    window.dispatchEvent(new Event(NOTIF_READ_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function clearReadIds(orgId: string, userId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(readStorageKey(orgId, userId));
    window.dispatchEvent(new Event(NOTIF_READ_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function filterNotificationsByPrefs(
  items: NotificationItem[],
  prefs: NotificationPrefs,
): NotificationItem[] {
  return items.filter((item) => {
    switch (item.kind) {
      case "overdue":
        return prefs.overdue;
      case "due_today":
        return prefs.dueToday;
      case "upcoming":
        return prefs.upcoming;
      case "application":
        return prefs.applications;
      case "payment":
        return prefs.payments;
    }
  });
}
