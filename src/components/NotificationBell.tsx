"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter } from "next/navigation";
import { isInterceptableHref, useAppNavigate } from "@/components/AppNavigationContext";
import {
  NOTIF_PREFS_EVENT,
  NOTIF_READ_EVENT,
  filterNotificationsByPrefs,
  loadNotificationPrefs,
  loadReadIds,
  saveNotificationPrefs,
  saveReadIds,
  type NotificationItem,
  type NotificationPrefs,
  type NotificationsResponse,
} from "@/lib/notifications";

type TabFilter = "all" | "urgent" | "apps" | "payments";

const TONE_DOT: Record<NotificationItem["tone"], string> = {
  rose: "bg-rose-500",
  amber: "bg-amber-500",
  emerald: "bg-[#148f47] dark:bg-emerald-400",
  sky: "bg-sky-500",
};

const TONE_BADGE: Record<NotificationItem["tone"], string> = {
  rose: "bg-rose-500/12 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300",
  amber: "bg-amber-500/12 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300",
  emerald: "bg-emerald-500/12 text-[#116b35] dark:bg-emerald-400/15 dark:text-emerald-300",
  sky: "bg-sky-500/12 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300",
};

const KIND_ICON: Record<NotificationItem["kind"], string> = {
  overdue: "⚑",
  due_today: "◷",
  upcoming: "◎",
  application: "✉",
  payment: "₽",
};

export interface OfflinePendingQueueInfo {
  count: number;
  errorCount?: number;
  labels: string[];
  syncing: boolean;
  onSync: () => void;
}

export function NotificationBell({
  userId,
  orgId,
  canManageSettings,
  compact = false,
  offlineData,
  offlinePendingQueue,
  onOpenChange,
}: {
  userId: string;
  orgId: string;
  canManageSettings: boolean;
  compact?: boolean;
  offlineData?: NotificationsResponse | null;
  offlinePendingQueue?: OfflinePendingQueueInfo | null;
  onOpenChange?: (open: boolean) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const appNavigate = useAppNavigate();
  const isOfflineMode = offlineData !== undefined;

  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<NotificationsResponse | null>(null);
  const [prefs, setPrefs] = useState<NotificationPrefs>(() => loadNotificationPrefs(orgId, userId, 3));
  const [readIds, setReadIds] = useState<Set<string>>(() => loadReadIds(orgId, userId));
  const [filter, setFilter] = useState<TabFilter>("all");
  const [pos, setPos] = useState<{ top: number; left: number; width: number }>({ top: 64, left: 12, width: 340 });

  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastFetchRef = useRef<number>(0);
  const orgReminderDaysRef = useRef<number>(3);
  const notifiedIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    setMounted(true);
    setPrefs(loadNotificationPrefs(orgId, userId, 3));
    setReadIds(loadReadIds(orgId, userId));
  }, [orgId, userId]);

  const fetchNotifications = useCallback(
    async (upcomingDays: number, silent = false) => {
      if (isOfflineMode) return;
      if (!silent) setLoading(true);
      try {
        const res = await fetch(`/api/notifications?days=${encodeURIComponent(String(upcomingDays))}`, {
          cache: "no-store",
        });
        if (!res.ok) return;
        const json = (await res.json()) as NotificationsResponse;
        setData(json);
        if (typeof json.orgReminderDaysBefore === "number") orgReminderDaysRef.current = json.orgReminderDaysBefore;
        if (json.serverPrefs) {
          setPrefs(json.serverPrefs);
          saveNotificationPrefs(orgId, userId, json.serverPrefs, false);
        }
        if (Array.isArray(json.serverReadIds)) {
          const nextRead = new Set(json.serverReadIds);
          setReadIds(nextRead);
          saveReadIds(orgId, userId, nextRead, false);
        }
        lastFetchRef.current = Date.now();
      } catch {
        // ignore network errors silently
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [orgId, userId, isOfflineMode],
  );

  // Первичная загрузка и синхронизация с настройками / прочитанными.
  useEffect(() => {
    const currentPrefs = loadNotificationPrefs(orgId, userId, 3);
    setPrefs(currentPrefs);
    fetchNotifications(currentPrefs.upcomingDays, true);

    const onPrefsChange = () => {
      const next = loadNotificationPrefs(orgId, userId, orgReminderDaysRef.current);
      setPrefs(next);
      fetchNotifications(next.upcomingDays, true);
    };
    const onReadChange = () => {
      setReadIds(loadReadIds(orgId, userId));
    };
    const onFocus = () => {
      if (Date.now() - lastFetchRef.current > 30_000) {
        const p = loadNotificationPrefs(orgId, userId, orgReminderDaysRef.current);
        fetchNotifications(p.upcomingDays, true);
      }
    };

    window.addEventListener(NOTIF_PREFS_EVENT, onPrefsChange);
    window.addEventListener(NOTIF_READ_EVENT, onReadChange);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener(NOTIF_PREFS_EVENT, onPrefsChange);
      window.removeEventListener(NOTIF_READ_EVENT, onReadChange);
      window.removeEventListener("focus", onFocus);
    };
  }, [orgId, userId, fetchNotifications]);

  // Закрывать поповер при смене маршрута.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    onOpenChange?.(open);
  }, [open, onOpenChange]);

  const effectiveData = isOfflineMode ? offlineData ?? null : data;

  const visibleItems = useMemo(() => {
    if (!effectiveData) return [];
    return filterNotificationsByPrefs(effectiveData.items, prefs);
  }, [effectiveData, prefs]);

  const unreadItems = useMemo(
    () => visibleItems.filter((it) => !readIds.has(it.id)),
    [visibleItems, readIds],
  );

  const hasUrgentUnread = useMemo(
    () => unreadItems.some((it) => it.kind === "overdue" || it.kind === "due_today"),
    [unreadItems],
  );

  // Браузерные уведомления (если пользователь сам включил в настройках).
  useEffect(() => {
    if (!prefs.browserAlerts) return;
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (window.Notification.permission !== "granted") return;

    const freshUrgent = unreadItems.filter(
      (it) =>
        (it.kind === "overdue" || it.kind === "due_today" || it.kind === "application") &&
        !notifiedIdsRef.current.has(it.id),
    );
    if (freshUrgent.length === 0) return;

    for (const it of freshUrgent) notifiedIdsRef.current.add(it.id);
    const first = freshUrgent[0];
    try {
      new window.Notification(
        freshUrgent.length === 1 ? first.title : `ГораСчёт: ${freshUrgent.length} новых событий`,
        {
          body: freshUrgent.length === 1 ? first.subtitle : `${first.title} — ${first.subtitle}`,
          icon: "/icon.svg",
          tag: "goraschet-notif",
        },
      );
    } catch {
      // ignore Notification constructor restrictions on some mobile browsers
    }
  }, [prefs.browserAlerts, unreadItems]);

  const updatePosition = useCallback(() => {
    const btn = buttonRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const margin = 12;
    const width = Math.min(vw - margin * 2, 380);
    // Выравниваем правый край по кнопке (или по правому краю экрана на узких телефонах),
    // а на десктопе слева в сайдбаре — выравниваем по левому краю кнопки.
    let left = compact ? rect.right - width : rect.left;
    if (left + width > vw - margin) left = vw - margin - width;
    if (left < margin) left = margin;
    const top = Math.min(window.innerHeight - 140, rect.bottom + 8);
    setPos({ top, left, width });
  }, [compact]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    fetchNotifications(prefs.upcomingDays, true);

    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node | null;
      if (!target) return;
      if (buttonRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onReposition = () => updatePosition();

    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onReposition);
    window.addEventListener("scroll", onReposition, true);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onReposition);
      window.removeEventListener("scroll", onReposition, true);
    };
  }, [open, updatePosition, fetchNotifications, prefs.upcomingDays]);

  const syncReadToServer = (ids: string[]) => {
    if (isOfflineMode || ids.length === 0) return;
    void fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }).catch(() => {});
  };

  const markRead = (id: string) => {
    const next = new Set(readIds);
    next.add(id);
    setReadIds(next);
    saveReadIds(orgId, userId, next);
    syncReadToServer([id]);
  };

  const markAllRead = () => {
    const ids = visibleItems.map((it) => it.id);
    const next = new Set(readIds);
    for (const id of ids) next.add(id);
    setReadIds(next);
    saveReadIds(orgId, userId, next);
    syncReadToServer(ids);
  };

  const navigateTo = (href: string) => {
    setOpen(false);
    if (appNavigate && isInterceptableHref(href)) {
      appNavigate(href);
    } else {
      router.push(href);
    }
  };

  const openItem = (item: NotificationItem) => {
    markRead(item.id);
    navigateTo(item.href);
  };

  const openHref = (href: string) => {
    navigateTo(href);
  };

  const filteredItems = useMemo(() => {
    if (filter === "urgent") {
      return visibleItems.filter((it) => it.kind === "overdue" || it.kind === "due_today");
    }
    if (filter === "apps") {
      return visibleItems.filter((it) => it.kind === "application");
    }
    if (filter === "payments") {
      return visibleItems.filter((it) => it.kind === "payment" || it.kind === "upcoming");
    }
    return visibleItems;
  }, [visibleItems, filter]);

  const unreadCount = unreadItems.length;
  const pendingQueueCount = offlinePendingQueue?.count ?? 0;
  const totalBadgeCount = unreadCount + pendingQueueCount;
  const badgeText = totalBadgeCount > 9 ? "9+" : String(totalBadgeCount);
  const settingsHref = canManageSettings ? "/settings?tab=notifications" : "/settings/notifications";

  const urgentCount = visibleItems.filter((it) => it.kind === "overdue" || it.kind === "due_today").length;
  const appsCount = visibleItems.filter((it) => it.kind === "application").length;

  const popover =
    open && mounted
      ? createPortal(
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Уведомления"
            style={{ top: pos.top, left: pos.left, width: pos.width }}
            className="fixed z-[120] overflow-hidden rounded-[24px] border border-[#0f2d1e]/[0.08] bg-white/95 shadow-[0_18px_48px_rgba(13,33,24,0.18)] backdrop-blur-xl backdrop-saturate-150 animate-enter dark:border-emerald-400/15 dark:bg-[#0f1f18]/95 dark:shadow-[0_20px_54px_rgba(0,0,0,0.55)]"
          >
            {/* Шапка поповера */}
            <div className="flex items-center justify-between gap-2 border-b border-[#0f2d1e]/[0.07] px-4 py-3 dark:border-emerald-400/10">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-[#0d2118] dark:text-white">Уведомления</span>
                {totalBadgeCount > 0 && (
                  <span
                    className={
                      "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums text-white " +
                      (hasUrgentUnread ? "bg-rose-600" : "bg-[#148f47]")
                    }
                  >
                    {totalBadgeCount}
                  </span>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={markAllRead}
                    className="rounded-full px-2.5 py-1 text-[11px] font-semibold text-[#148f47] transition hover:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-400/10"
                  >
                    Прочитать всё
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openHref(settingsHref)}
                  aria-label="Настройки уведомлений"
                  title="Настройки уведомлений"
                  className="flex h-7 w-7 items-center justify-center rounded-full text-sm text-[#4a6658] transition hover:bg-emerald-500/10 hover:text-[#148f47] dark:text-emerald-200/70 dark:hover:bg-emerald-400/10 dark:hover:text-emerald-300"
                >
                  ⚙
                </button>
              </div>
            </div>

            {/* Компактные фильтры */}
            {visibleItems.length > 0 && (
              <div className="flex items-center gap-1 overflow-x-auto border-b border-[#0f2d1e]/[0.06] px-3 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-emerald-400/10">
                {(
                  [
                    { id: "all", label: "Все", count: visibleItems.length },
                    { id: "urgent", label: "Срочные", count: urgentCount },
                    ...(appsCount > 0 ? [{ id: "apps" as const, label: "Заявки", count: appsCount }] : []),
                    { id: "payments", label: "Платежи", count: visibleItems.filter((i) => i.kind === "payment" || i.kind === "upcoming").length },
                  ] as const
                ).map((t) => {
                  const active = filter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setFilter(t.id)}
                      className={
                        "inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition " +
                        (active
                          ? "bg-[#148f47] text-white shadow-sm dark:bg-emerald-600"
                          : "bg-[#f2faf5] text-[#3d5b4c] hover:bg-emerald-500/10 dark:bg-emerald-950/50 dark:text-emerald-200/75")
                      }
                    >
                      <span>{t.label}</span>
                      {t.count > 0 && (
                        <span className={"tabular-nums " + (active ? "text-white/85" : "text-[#6b8577] dark:text-emerald-200/50")}>
                          {t.count}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Список уведомлений */}
            <div className="max-h-[min(58dvh,400px)] overflow-y-auto overscroll-contain">
              {offlinePendingQueue && offlinePendingQueue.count > 0 && (
                <div className="border-b border-amber-200/70 bg-amber-50/85 px-4 py-3 text-xs dark:border-amber-500/20 dark:bg-amber-950/35">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-amber-800 dark:text-amber-300">
                      В очереди на отправку: {offlinePendingQueue.count}
                      {offlinePendingQueue.errorCount ? ` (ошибок: ${offlinePendingQueue.errorCount})` : ""}
                    </span>
                    <button
                      type="button"
                      disabled={offlinePendingQueue.syncing}
                      onClick={() => offlinePendingQueue.onSync()}
                      className="shrink-0 rounded-full bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-amber-700 disabled:opacity-60"
                    >
                      {offlinePendingQueue.syncing ? "Синхронизация…" : "Синхронизировать"}
                    </button>
                  </div>
                  {offlinePendingQueue.labels.length > 0 && (
                    <ul className="mt-1.5 space-y-0.5 text-[11px] text-amber-900/80 dark:text-amber-200/80">
                      {offlinePendingQueue.labels.slice(0, 4).map((lbl, idx) => (
                        <li key={idx} className="truncate">
                          • {lbl}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {loading && !effectiveData ? (
                <div className="px-4 py-8 text-center text-xs text-[#6b8577] dark:text-emerald-200/55">
                  Загружаем уведомления…
                </div>
              ) : filteredItems.length === 0 && pendingQueueCount === 0 ? (
                <div className="px-4 py-8 text-center">
                  <div className="mx-auto mb-2 flex h-10 w-10 items-center justify-center rounded-2xl bg-emerald-500/10 text-lg text-[#148f47] dark:bg-emerald-400/15 dark:text-emerald-300">
                    ✓
                  </div>
                  <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                    Всё спокойно
                  </div>
                  <div className="mt-0.5 text-xs text-[#6b8577] dark:text-emerald-200/55">
                    Новых уведомлений в этом разделе нет
                  </div>
                </div>
              ) : (
                <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                  {filteredItems.map((item) => {
                    const isRead = readIds.has(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => openItem(item)}
                          className={
                            "flex w-full items-start gap-3 px-4 py-3 text-left transition active:scale-[0.99] " +
                            (isRead
                              ? "opacity-70 hover:bg-emerald-500/[0.04] dark:hover:bg-emerald-400/[0.06]"
                              : "bg-emerald-500/[0.03] hover:bg-emerald-500/[0.07] dark:bg-emerald-400/[0.04] dark:hover:bg-emerald-400/[0.09]")
                          }
                        >
                          <span
                            className={
                              "mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-sm font-semibold " +
                              TONE_BADGE[item.tone]
                            }
                            aria-hidden
                          >
                            {KIND_ICON[item.kind]}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13px] font-semibold text-[#0d2118] dark:text-white">
                                {item.title}
                              </span>
                              {!isRead && (
                                <span
                                  className={"h-2 w-2 shrink-0 rounded-full " + TONE_DOT[item.tone]}
                                  aria-label="Непрочитано"
                                />
                              )}
                            </div>
                            <div className="mt-0.5 truncate text-xs text-[#4a6658] dark:text-emerald-100/75">
                              {item.subtitle}
                            </div>
                            <div className="mt-1 text-[11px] font-medium text-[#6b8577] dark:text-emerald-200/50">
                              {item.dateLabel}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Нижняя панель */}
            <div className="flex items-center justify-between gap-2 border-t border-[#0f2d1e]/[0.07] bg-[#f7fcf9]/80 px-4 py-2.5 text-xs dark:border-emerald-400/10 dark:bg-[#0a1611]/70">
              <button
                type="button"
                onClick={() => openHref("/today")}
                className="font-semibold text-[#148f47] hover:underline dark:text-emerald-300"
              >
                Все события →
              </button>
              <button
                type="button"
                onClick={() => openHref(settingsHref)}
                className="font-medium text-[#567164] hover:text-[#148f47] dark:text-emerald-200/65 dark:hover:text-emerald-300"
              >
                Настройки
              </button>
            </div>
          </div>,
          document.body,
        )
      : null;

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={totalBadgeCount > 0 ? `Уведомления (${totalBadgeCount})` : "Уведомления"}
        aria-expanded={open}
        aria-haspopup="dialog"
        className={
          compact
            ? "btn-sec btn-sm relative flex h-8 w-8 items-center justify-center rounded-full p-0"
            : "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4fbf7] text-[#2c473a] transition hover:border-emerald-300 hover:bg-[#ecfdf3] dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-emerald-200 dark:hover:bg-emerald-950/70"
        }
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className={compact ? "h-4 w-4" : "h-[18px] w-[18px]"}
          aria-hidden
        >
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
        </svg>
        {totalBadgeCount > 0 && (
          <span
            className={
              "pointer-events-none absolute -right-1 -top-1 flex min-w-[17px] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-[17px] tabular-nums text-white shadow-sm ring-2 ring-white dark:ring-[#0d1f17] " +
              (hasUrgentUnread ? "bg-rose-600" : "bg-[#148f47]")
            }
          >
            {badgeText}
          </span>
        )}
      </button>
      {popover}
    </>
  );
}
