// Типы и настройки центра уведомлений (колокольчик в шапке).
// Настройки и прочитанные события синхронизируются с PostgreSQL (User.notificationPrefs / notificationReadIds)
// и кэшируются в localStorage для мгновенного отображения без мерцания.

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

export interface NotificationPrefs {
  overdue: boolean;
  dueToday: boolean;
  upcoming: boolean;
  upcomingDays: number;
  applications: boolean;
  payments: boolean;
  browserAlerts: boolean;
}

export interface NotificationsResponse {
  items: NotificationItem[];
  counts: NotificationCounts;
  orgReminderDaysBefore: number;
  canManageSettings: boolean;
  serverPrefs?: NotificationPrefs;
  serverReadIds?: string[];
}

export const NOTIF_PREFS_EVENT = "goraschet-notif-prefs-changed";
export const NOTIF_READ_EVENT = "goraschet-notif-read-changed";
export const MAX_READ_IDS = 300;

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

export function normalizeNotificationPrefs(
  raw: unknown,
  defaultUpcomingDays = 3,
): NotificationPrefs {
  const base = defaultNotificationPrefs(defaultUpcomingDays);
  if (!raw || typeof raw !== "object") return base;
  const p = raw as Partial<NotificationPrefs>;
  const days =
    typeof p.upcomingDays === "number" && Number.isFinite(p.upcomingDays)
      ? Math.min(7, Math.max(1, Math.round(p.upcomingDays)))
      : base.upcomingDays;
  return {
    overdue: typeof p.overdue === "boolean" ? p.overdue : base.overdue,
    dueToday: typeof p.dueToday === "boolean" ? p.dueToday : base.dueToday,
    upcoming: typeof p.upcoming === "boolean" ? p.upcoming : base.upcoming,
    upcomingDays: days,
    applications: typeof p.applications === "boolean" ? p.applications : base.applications,
    payments: typeof p.payments === "boolean" ? p.payments : base.payments,
    browserAlerts: typeof p.browserAlerts === "boolean" ? p.browserAlerts : base.browserAlerts,
  };
}

export function mergeReadIds(existing: Iterable<string>, incoming: Iterable<string>): string[] {
  const set = new Set<string>();
  for (const id of existing) {
    if (typeof id === "string" && id.trim()) set.add(id.trim());
  }
  for (const id of incoming) {
    if (typeof id === "string" && id.trim()) set.add(id.trim());
  }
  const arr = Array.from(set);
  return arr.length > MAX_READ_IDS ? arr.slice(arr.length - MAX_READ_IDS) : arr;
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
    return normalizeNotificationPrefs(JSON.parse(raw), defaultUpcomingDays);
  } catch {
    return base;
  }
}

export function saveNotificationPrefs(orgId: string, userId: string, prefs: NotificationPrefs, emit = true): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(prefsStorageKey(orgId, userId), JSON.stringify(prefs));
    if (emit) window.dispatchEvent(new Event(NOTIF_PREFS_EVENT));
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

export function saveReadIds(orgId: string, userId: string, ids: Set<string>, emit = true): void {
  if (typeof window === "undefined") return;
  try {
    const arr = Array.from(ids);
    const trimmed = arr.length > MAX_READ_IDS ? arr.slice(arr.length - MAX_READ_IDS) : arr;
    window.localStorage.setItem(readStorageKey(orgId, userId), JSON.stringify(trimmed));
    if (emit) window.dispatchEvent(new Event(NOTIF_READ_EVENT));
  } catch {
    // ignore storage errors
  }
}

export function clearReadIds(orgId: string, userId: string, emit = true): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(readStorageKey(orgId, userId));
    if (emit) window.dispatchEvent(new Event(NOTIF_READ_EVENT));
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
