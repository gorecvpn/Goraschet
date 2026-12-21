import { addDays, diffDays, formatDate, todayDate, toISODate } from "./dates";
import { formatRub } from "./money";
import type { NotificationItem, NotificationsResponse } from "./notifications";
import type { OfflineSnapshot } from "./offlineSyncPure";

function pluralDays(n: number): string {
  const abs = Math.abs(n);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return `${abs} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${abs} дня`;
  return `${abs} дней`;
}

function parseIsoDateUtc(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split("-").map((v) => parseInt(v, 10));
  return new Date(Date.UTC(y || 2026, (m || 1) - 1, d || 1));
}

/**
 * Строит список уведомлений для NotificationBell из локального офлайн-снимка
 * (формат идентичен ответу GET /api/notifications).
 */
export function buildOfflineNotifications(
  snapshot: OfflineSnapshot,
  upcomingDaysOverride?: number,
  nowDate?: Date,
): NotificationsResponse {
  const orgDays = Math.min(7, Math.max(1, snapshot.org?.reminderBeforeDays || 3));
  const upcomingDays =
    typeof upcomingDaysOverride === "number" && Number.isFinite(upcomingDaysOverride)
      ? Math.min(7, Math.max(1, Math.round(upcomingDaysOverride)))
      : orgDays;

  const today = nowDate ? new Date(Date.UTC(nowDate.getUTCFullYear(), nowDate.getUTCMonth(), nowDate.getUTCDate())) : todayDate();
  const todayIso = toISODate(today);
  const upcomingLimitIso = toISODate(addDays(today, upcomingDays));
  const yesterdayIso = toISODate(addDays(today, -1));

  const prefix = snapshot.org?.contractPrefix ?? "№";
  const role = snapshot.user?.role ?? "OWNER";
  const canSeeApps = role === "OWNER" || role === "MANAGER";
  const canSeePayments = role !== "COLLECTOR";
  const canManageSettings = snapshot.permissions?.isOwner ?? role === "OWNER";

  const overdueItems: NotificationItem[] = [];
  const dueTodayItems: NotificationItem[] = [];
  const upcomingItems: NotificationItem[] = [];

  for (const c of snapshot.contracts) {
    if (c.status !== "ACTIVE") continue;
    const numLabel = prefix + c.number;

    if (Array.isArray(c.schedule) && c.schedule.length > 0) {
      for (let i = 0; i < c.schedule.length; i++) {
        const it = c.schedule[i];
        const left = it.amount - it.paidAmount;
        if (left <= 0) continue;
        const iso = it.dueDate.slice(0, 10);
        if (iso > upcomingLimitIso) continue;
        const dueDateObj = parseIsoDateUtc(iso);
        const diff = diffDays(dueDateObj, today);

        if (diff < 0) {
          const lateDays = -diff;
          overdueItems.push({
            id: `overdue:${c.id}:${i}:${iso}`,
            kind: "overdue",
            title: `Задержка платежа · ${numLabel}`,
            subtitle: `${c.clientName} · ${formatRub(left)}`,
            amount: left,
            date: iso,
            dateLabel: `Задержка ${pluralDays(lateDays)}`,
            href: `/contracts/${c.id}`,
            tone: "rose",
          });
        } else if (diff === 0) {
          dueTodayItems.push({
            id: `due_today:${c.id}:${i}:${iso}`,
            kind: "due_today",
            title: `Оплата сегодня · ${numLabel}`,
            subtitle: `${c.clientName} · ${formatRub(left)}`,
            amount: left,
            date: iso,
            dateLabel: "Сегодня",
            href: `/contracts/${c.id}`,
            tone: "amber",
          });
        } else if (diff <= upcomingDays) {
          upcomingItems.push({
            id: `upcoming:${c.id}:${i}:${iso}`,
            kind: "upcoming",
            title: `Скоро оплата · ${numLabel}`,
            subtitle: `${c.clientName} · ${formatRub(left)}`,
            amount: left,
            date: iso,
            dateLabel: diff === 1 ? "Завтра" : `Через ${pluralDays(diff)} (${formatDate(dueDateObj)})`,
            href: `/contracts/${c.id}`,
            tone: "sky",
          });
        }
      }
    } else if (c.isOverdue && c.overdueAmount > 0) {
      const iso = c.nextDueDate ? c.nextDueDate.slice(0, 10) : todayIso;
      overdueItems.push({
        id: `overdue:${c.id}:${iso}`,
        kind: "overdue",
        title: `Задержка платежа · ${numLabel}`,
        subtitle: `${c.clientName} · ${formatRub(c.overdueAmount)}`,
        amount: c.overdueAmount,
        date: iso,
        dateLabel: `Задержка ${pluralDays(Math.max(1, c.daysOverdue))}`,
        href: `/contracts/${c.id}`,
        tone: "rose",
      });
    } else if (c.nextDueDate && c.nextDueAmount > 0) {
      const iso = c.nextDueDate.slice(0, 10);
      if (iso === todayIso) {
        dueTodayItems.push({
          id: `due_today:${c.id}:${iso}`,
          kind: "due_today",
          title: `Оплата сегодня · ${numLabel}`,
          subtitle: `${c.clientName} · ${formatRub(c.nextDueAmount)}`,
          amount: c.nextDueAmount,
          date: iso,
          dateLabel: "Сегодня",
          href: `/contracts/${c.id}`,
          tone: "amber",
        });
      } else if (iso > todayIso && iso <= upcomingLimitIso) {
        const dueDateObj = parseIsoDateUtc(iso);
        const diff = diffDays(dueDateObj, today);
        upcomingItems.push({
          id: `upcoming:${c.id}:${iso}`,
          kind: "upcoming",
          title: `Скоро оплата · ${numLabel}`,
          subtitle: `${c.clientName} · ${formatRub(c.nextDueAmount)}`,
          amount: c.nextDueAmount,
          date: iso,
          dateLabel: diff === 1 ? "Завтра" : `Через ${pluralDays(diff)} (${formatDate(dueDateObj)})`,
          href: `/contracts/${c.id}`,
          tone: "sky",
        });
      }
    }
  }

  // Обещания оплаты на сегодня из contacts
  const contractById = new Map(snapshot.contracts.map((c) => [c.id, c]));
  for (const log of snapshot.contacts ?? []) {
    if (log.type !== "PROMISE" || !log.promiseDate) continue;
    const pIso = log.promiseDate.slice(0, 10);
    if (pIso !== todayIso) continue;
    const c = contractById.get(log.contractId);
    if (!c || c.status !== "ACTIVE") continue;
    const numLabel = prefix + c.number;
    const amt = log.promiseAmount && log.promiseAmount > 0 ? ` · ${formatRub(log.promiseAmount)}` : "";
    dueTodayItems.push({
      id: `promise:${log.id}:${pIso}`,
      kind: "due_today",
      title: `Обещание оплаты · ${numLabel}`,
      subtitle: `${c.clientName}${amt}`,
      amount: log.promiseAmount ?? undefined,
      date: pIso,
      dateLabel: "Сегодня (обещание)",
      href: `/contracts/${c.id}`,
      tone: "amber",
    });
  }

  const appItems: NotificationItem[] = canSeeApps
    ? (snapshot.applications ?? [])
        .filter((a) => a.status === "NEW" || a.status === "IN_REVIEW")
        .slice(0, 10)
        .map((a) => ({
          id: `app:${a.id}`,
          kind: "application",
          title: a.status === "NEW" ? "Новая заявка" : "Заявка на проверке",
          subtitle: `${a.fullName} · ${a.productName} (${formatRub(a.price)})`,
          amount: a.price,
          date: a.createdAt.slice(0, 10),
          dateLabel: formatDate(parseIsoDateUtc(a.createdAt)),
          href: "/applications",
          tone: "emerald",
        }))
    : [];

  const paymentItems: NotificationItem[] = canSeePayments
    ? (snapshot.recentPayments ?? [])
        .filter((p) => p.date.slice(0, 10) >= yesterdayIso)
        .slice(0, 8)
        .map((p) => ({
          id: `payment:${p.id}`,
          kind: "payment",
          title: `Поступил платёж · ${prefix}${p.contractNumber}`,
          subtitle: `${p.clientName} · ${formatRub(p.amount)}`,
          amount: p.amount,
          date: p.date.slice(0, 10),
          dateLabel: p.date.slice(0, 10) === todayIso ? "Сегодня" : formatDate(parseIsoDateUtc(p.date)),
          href: `/contracts/${p.contractId}`,
          tone: "emerald",
        }))
    : [];

  overdueItems.sort((a, b) => a.date.localeCompare(b.date));
  dueTodayItems.sort((a, b) => (b.amount ?? 0) - (a.amount ?? 0));
  upcomingItems.sort((a, b) => a.date.localeCompare(b.date));

  const items: NotificationItem[] = [
    ...overdueItems.slice(0, 15),
    ...dueTodayItems.slice(0, 12),
    ...appItems.slice(0, 10),
    ...upcomingItems.slice(0, 10),
    ...paymentItems.slice(0, 8),
  ];

  const counts = {
    overdue: overdueItems.length,
    dueToday: dueTodayItems.length,
    upcoming: upcomingItems.length,
    applications: appItems.length,
    payments: paymentItems.length,
    total: items.length,
  };

  return {
    items,
    counts,
    orgReminderDaysBefore: orgDays,
    canManageSettings,
  };
}
