import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { contractScope } from "@/lib/access";
import { addDays, diffDays, formatDate, todayDate, toISODate } from "@/lib/dates";
import { formatRub } from "@/lib/money";
import { normalizeNotificationPrefs, type NotificationItem, type NotificationsResponse } from "@/lib/notifications";

export const dynamic = "force-dynamic";

function pluralDays(n: number): string {
  const abs = Math.abs(n);
  const mod10 = abs % 10;
  const mod100 = abs % 100;
  if (mod10 === 1 && mod100 !== 11) return `${abs} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${abs} дня`;
  return `${abs} дней`;
}

export async function GET(req: Request) {
  const u = await getCurrentUser();
  if (!u) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { searchParams } = new URL(req.url);
  const rawDays = parseInt(searchParams.get("days") ?? "", 10);
  const orgDays = Math.min(7, Math.max(1, u.org.reminderDaysBefore || 3));
  const serverPrefs = normalizeNotificationPrefs(u.notificationPrefs, orgDays);
  const upcomingDays = Number.isFinite(rawDays) ? Math.min(7, Math.max(1, rawDays)) : serverPrefs.upcomingDays;

  const today = todayDate();
  const upcomingLimit = addDays(today, upcomingDays);
  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const scope = contractScope(u);

  const canSeeApps = u.role === "OWNER" || u.role === "MANAGER";
  const canSeePayments = u.role !== "COLLECTOR";

  const [contracts, applications, recentPayments] = await Promise.all([
    prisma.contract.findMany({
      where: { ...scope, status: "ACTIVE" },
      select: {
        id: true,
        number: true,
        productName: true,
        client: { select: { id: true, fullName: true } },
        schedule: {
          where: { dueDate: { lte: upcomingLimit } },
          orderBy: { dueDate: "asc" },
          select: { id: true, dueDate: true, amount: true, paidAmount: true },
        },
      },
    }),
    canSeeApps
      ? prisma.application.findMany({
          where: { orgId: u.orgId, status: { in: ["NEW", "IN_REVIEW"] } },
          orderBy: { createdAt: "desc" },
          take: 10,
          select: {
            id: true,
            fullName: true,
            productName: true,
            price: true,
            status: true,
            createdAt: true,
          },
        })
      : Promise.resolve([]),
    canSeePayments
      ? prisma.payment.findMany({
          where: {
            orgId: u.orgId,
            createdAt: { gte: since24h },
            contract: scope,
          },
          orderBy: { createdAt: "desc" },
          take: 8,
          select: {
            id: true,
            amount: true,
            date: true,
            createdAt: true,
            contractId: true,
            contract: {
              select: {
                number: true,
                client: { select: { fullName: true } },
              },
            },
          },
        })
      : Promise.resolve([]),
  ]);

  const overdueItems: NotificationItem[] = [];
  const dueTodayItems: NotificationItem[] = [];
  const upcomingItems: NotificationItem[] = [];

  for (const c of contracts) {
    const numLabel = u.org.contractPrefix + c.number;
    for (const it of c.schedule) {
      const left = it.amount - it.paidAmount;
      if (left <= 0) continue;
      const iso = toISODate(it.dueDate);
      const diff = diffDays(it.dueDate, today);

      if (diff < 0) {
        const lateDays = -diff;
        overdueItems.push({
          id: `overdue:${it.id}:${iso}`,
          kind: "overdue",
          title: `Задержка платежа · ${numLabel}`,
          subtitle: `${c.client.fullName} · ${formatRub(left)}`,
          amount: left,
          date: iso,
          dateLabel: `Задержка ${pluralDays(lateDays)}`,
          href: `/contracts/${c.id}`,
          tone: "rose",
        });
      } else if (diff === 0) {
        dueTodayItems.push({
          id: `due:${it.id}:${iso}`,
          kind: "due_today",
          title: `Платёж сегодня · ${numLabel}`,
          subtitle: `${c.client.fullName} · ${formatRub(left)}`,
          amount: left,
          date: iso,
          dateLabel: "Сегодня",
          href: `/contracts/${c.id}`,
          tone: "amber",
        });
      } else {
        upcomingItems.push({
          id: `upcoming:${it.id}:${iso}`,
          kind: "upcoming",
          title: `Скоро платёж · ${numLabel}`,
          subtitle: `${c.client.fullName} · ${formatRub(left)}`,
          amount: left,
          date: iso,
          dateLabel: diff === 1 ? "Завтра" : `Через ${pluralDays(diff)}`,
          href: `/contracts/${c.id}`,
          tone: "sky",
        });
      }
    }
  }

  overdueItems.sort((a, b) => a.date.localeCompare(b.date));
  upcomingItems.sort((a, b) => a.date.localeCompare(b.date));

  const appItems: NotificationItem[] = applications.map((a) => ({
    id: `app:${a.id}`,
    kind: "application",
    title: a.status === "NEW" ? "Новая заявка" : "Заявка на рассмотрении",
    subtitle: `${a.fullName} · ${a.productName} (${formatRub(a.price)})`,
    amount: a.price,
    date: a.createdAt.toISOString(),
    dateLabel: formatDate(a.createdAt),
    href: "/applications",
    tone: "emerald",
  }));

  const payItems: NotificationItem[] = recentPayments.map((p) => {
    const numLabel = u.org.contractPrefix + p.contract.number;
    return {
      id: `pay:${p.id}`,
      kind: "payment",
      title: `Принята оплата · ${numLabel}`,
      subtitle: `${p.contract.client.fullName} · ${formatRub(p.amount)}`,
      amount: p.amount,
      date: p.createdAt.toISOString(),
      dateLabel: formatDate(p.date),
      href: `/contracts/${p.contractId}`,
      tone: "emerald",
    };
  });

  const cappedOverdue = overdueItems.slice(0, 15);
  const cappedDueToday = dueTodayItems.slice(0, 15);
  const cappedUpcoming = upcomingItems.slice(0, 15);

  const items: NotificationItem[] = [
    ...cappedOverdue,
    ...cappedDueToday,
    ...appItems,
    ...cappedUpcoming,
    ...payItems,
  ];

  const payload: NotificationsResponse = {
    items,
    counts: {
      overdue: overdueItems.length,
      dueToday: dueTodayItems.length,
      upcoming: upcomingItems.length,
      applications: appItems.length,
      payments: payItems.length,
      total: items.length,
    },
    orgReminderDaysBefore: orgDays,
    canManageSettings: u.role === "OWNER",
    serverPrefs,
    serverReadIds: u.notificationReadIds ?? [],
  };

  return NextResponse.json(payload);
}
