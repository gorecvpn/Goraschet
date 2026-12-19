"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Badge, Card } from "@/components/ui";
import {
  clearReadIds,
  loadNotificationPrefs,
  saveNotificationPrefs,
  type NotificationPrefs,
} from "@/lib/notifications";

interface OrgReminderSummary {
  remindersEnabled: boolean;
  reminderDaysBefore: number;
  reminderOnDueDay: boolean;
  hasTelegramToken: boolean;
}

export function NotificationSettingsPanel({
  userId,
  orgId,
  canManageOrgReminders,
  orgSummary,
  showRemindersTabLink = false,
}: {
  userId: string;
  orgId: string;
  canManageOrgReminders: boolean;
  orgSummary?: OrgReminderSummary;
  showRemindersTabLink?: boolean;
}) {
  const defaultDays = orgSummary?.reminderDaysBefore ?? 3;
  const [prefs, setPrefs] = useState<NotificationPrefs>(() =>
    loadNotificationPrefs(orgId, userId, defaultDays),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">("default");

  useEffect(() => {
    setPrefs(loadNotificationPrefs(orgId, userId, defaultDays));
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermission(window.Notification.permission);
    } else {
      setPermission("unsupported");
    }
    let cancelled = false;
    fetch("/api/notifications/preferences", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json: { prefs?: NotificationPrefs } | null) => {
        if (!cancelled && json?.prefs) {
          setPrefs(json.prefs);
          saveNotificationPrefs(orgId, userId, json.prefs, false);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [orgId, userId, defaultDays]);

  const flashSaved = (msg: string) => {
    setSavedNotice(msg);
    window.setTimeout(() => setSavedNotice(null), 2200);
  };

  const update = (patch: Partial<NotificationPrefs>) => {
    const next = { ...prefs, ...patch };
    setPrefs(next);
    saveNotificationPrefs(orgId, userId, next);
    flashSaved("Сохранено и синхронизировано");
    void fetch("/api/notifications/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    }).catch(() => {});
  };

  const enableBrowserAlerts = async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    try {
      const result = await window.Notification.requestPermission();
      setPermission(result);
      if (result === "granted") {
        update({ browserAlerts: true });
        try {
          new window.Notification("ГораСчёт", {
            body: "Уведомления в браузере успешно включены.",
            icon: "/icon.svg",
          });
        } catch {
          // ignore on browsers that require SW for Notification constructor
        }
      } else {
        update({ browserAlerts: false });
      }
    } catch {
      // ignore permission request errors
    }
  };

  const resetRead = () => {
    clearReadIds(orgId, userId);
    flashSaved("Все активные уведомления снова показаны");
    void fetch("/api/notifications/read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clear: true }),
    }).catch(() => {});
  };

  const toggleRow = (
    key: keyof Pick<NotificationPrefs, "overdue" | "dueToday" | "upcoming" | "applications" | "payments">,
    title: string,
    hint: string,
  ) => {
    const checked = prefs[key];
    return (
      <label className="flex cursor-pointer items-center justify-between gap-3 rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/70 px-3.5 py-3 transition hover:border-emerald-300/70 dark:border-emerald-400/10 dark:bg-[#0d1d16]/70">
        <div className="min-w-0">
          <div className="text-sm font-semibold text-[#0d2118] dark:text-white">{title}</div>
          <div className="muted text-xs">{hint}</div>
        </div>
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => update({ [key]: e.target.checked })}
          className="h-5 w-5 shrink-0 accent-[#148f47]"
        />
      </label>
    );
  };

  return (
    <div className="space-y-4">
      <Card
        title="Центр уведомлений (колокольчик в шапке)"
        actions={
          savedNotice ? (
            <Badge tone="green">{savedNotice}</Badge>
          ) : (
            <button type="button" onClick={resetRead} className="btn-sec btn-sm rounded-full">
              Сбросить прочитанные
            </button>
          )
        }
      >
        <p className="muted mb-3 text-sm">
          Выберите, какие события показывать в колокольчике в шапке кабинета. Настройки и отметки «прочитано» синхронизируются между телефоном и компьютером.
        </p>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {toggleRow(
            "overdue",
            "Задержки платежей",
            "Неоплаченные платежи по графику, чтобы вежливо связаться с клиентом",
          )}
          {toggleRow(
            "dueToday",
            "Платежи на сегодня",
            "Договоры с датой платежа сегодня",
          )}
          {toggleRow(
            "upcoming",
            "Предстоящие платежи",
            "Предупреждение заранее до даты платежа",
          )}
          {toggleRow(
            "applications",
            "Новые заявки",
            "Заявки с витрины и заявки на рассмотрении",
          )}
          {toggleRow(
            "payments",
            "Поступившие оплаты",
            "Свежие платежи, принятые за последние 24 часа",
          )}

          <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/70 px-3.5 py-3 dark:border-emerald-400/10 dark:bg-[#0d1d16]/70">
            <div className="min-w-0">
              <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                Горизонт предстоящих
              </div>
              <div className="muted text-xs">За сколько дней показывать будущие платежи</div>
            </div>
            <select
              aria-label="За сколько дней показывать будущие платежи"
              value={prefs.upcomingDays}
              disabled={!prefs.upcoming}
              onChange={(e) => update({ upcomingDays: Number(e.target.value) })}
              className="input w-24 shrink-0 text-center"
            >
              {[1, 2, 3, 5, 7].map((d) => (
                <option key={d} value={d}>
                  {d} дн.
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      <Card
        title="Уведомления на устройстве (браузер / PWA)"
        actions={
          permission === "granted" && prefs.browserAlerts ? (
            <Badge tone="green">Включены</Badge>
          ) : permission === "denied" ? (
            <Badge tone="red">Заблокированы</Badge>
          ) : permission === "unsupported" ? (
            <Badge tone="slate">Не поддерживается</Badge>
          ) : (
            <Badge tone="slate">Выключены</Badge>
          )
        }
      >
        <p className="muted mb-3 text-sm">
          Мгновенные системные уведомления о срочных платежах и новых заявках, пока открыт кабинет.
        </p>

        {permission === "unsupported" ? (
          <p className="muted text-xs">
            Текущий браузер не поддерживает системные уведомления. Колокольчик в шапке продолжает работать как обычно.
          </p>
        ) : permission === "denied" ? (
          <p className="text-xs text-rose-700 dark:text-rose-300">
            Доступ к уведомлениям запрещён в настройках браузера. Разрешите уведомления для этого сайта в настройках браузера, чтобы включить их.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            {permission === "granted" ? (
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium text-[#0d2118] dark:text-white">
                <input
                  type="checkbox"
                  checked={prefs.browserAlerts}
                  onChange={(e) => update({ browserAlerts: e.target.checked })}
                  className="h-5 w-5 accent-[#148f47]"
                />
                Показывать системные уведомления о срочных событиях
              </label>
            ) : (
              <button type="button" onClick={enableBrowserAlerts} className="btn btn-sm">
                Включить уведомления в браузере
              </button>
            )}
          </div>
        )}
      </Card>

      {canManageOrgReminders && orgSummary && (
        <Card
          title="Напоминания клиентам (Telegram и WhatsApp)"
          actions={
            <Badge tone={orgSummary.remindersEnabled ? "green" : "slate"}>
              {orgSummary.remindersEnabled ? "Активны" : "Выключены"}
            </Badge>
          }
        >
          <p className="muted mb-3 text-sm">
            Вежливые напоминания клиентам до даты платежа ({orgSummary.reminderDaysBefore} дн.), в день платежа (
            {orgSummary.reminderOnDueDay ? "вкл." : "выкл."}) и при задержке — без штрафов и угроз.
            {orgSummary.hasTelegramToken
              ? " Собственный Telegram-бот компании подключён."
              : " Telegram-бот компании пока не подключён."}
          </p>
          <div className="flex flex-wrap gap-2">
            {showRemindersTabLink ? (
              <Link href="/settings?tab=reminders" className="btn-sec btn-sm">
                Настроить шаблоны и Telegram-бота →
              </Link>
            ) : (
              <a href="#reminders" className="btn-sec btn-sm">
                Перейти к шаблонам и Telegram-боту →
              </a>
            )}
            <Link href="/reminders" className="btn-sec btn-sm">
              Очередь напоминаний →
            </Link>
          </div>
        </Card>
      )}
    </div>
  );
}
