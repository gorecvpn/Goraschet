import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { NotificationSettingsPanel } from "@/components/NotificationSettingsPanel";
import { AccountRecoveryCard } from "@/components/AccountRecoveryCard";

export const metadata = { title: "Уведомления" };

export default async function NotificationSettingsPage() {
  const u = await requireUser();
  const isOwner = u.role === "OWNER";
  const org = await prisma.organization.findUnique({
    where: { id: u.orgId },
    select: {
      remindersEnabled: true,
      reminderDaysBefore: true,
      reminderOnDueDay: true,
      reminderTelegramToken: true,
    },
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Уведомления"
        subtitle="Центр уведомлений в шапке и оповещения на устройстве"
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/today" className="btn-sec btn-sm">
              Все события
            </Link>
            {isOwner && (
              <Link href="/settings" className="btn-sec btn-sm">
                ← Все настройки
              </Link>
            )}
          </div>
        }
      />

      <NotificationSettingsPanel
        userId={u.id}
        orgId={u.orgId}
        canManageOrgReminders={isOwner}
        orgSummary={
          isOwner && org
            ? {
                remindersEnabled: org.remindersEnabled,
                reminderDaysBefore: org.reminderDaysBefore,
                reminderOnDueDay: org.reminderOnDueDay,
                hasTelegramToken: Boolean(org.reminderTelegramToken),
              }
            : undefined
        }
        showRemindersTabLink
      />

      {!isOwner && (
        <AccountRecoveryCard
          initialRecoveryCount={u.recoveryCodeHashes.length}
          initialTelegramChatId={u.telegramChatId}
          hasOrgTelegramBot={Boolean(org?.reminderTelegramToken)}
        />
      )}
    </div>
  );
}
