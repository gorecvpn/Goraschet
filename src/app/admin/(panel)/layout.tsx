import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/adminAuth";
import { ADMIN_ROLE_LABEL, normalizeAdminRole } from "@/lib/adminRbac";
import { prisma } from "@/lib/db";
import { computeSubscriptionStatus } from "@/lib/billing";
import { countActiveAnnouncements } from "@/lib/announcements";
import { todayDate } from "@/lib/dates";
import { AdminMobileMenu, AdminNavLinks } from "@/components/AdminShell";
import { NavLink } from "@/components/NavLink";
import { ThemeToggle } from "@/components/ThemeToggle";
import { adminLogoutAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata = {
  title: {
    default: "Супер-админ · ГораСчёт",
    template: "%s · Супер-админ · ГораСчёт",
  },
};

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requirePlatformAdmin();
  const separateDomain = Boolean((process.env.ADMIN_DOMAIN || "").trim());
  const siteUrl = (process.env.APP_URL || "").trim() || "/dashboard";

  const today = todayDate();
  const [orgsForBilling, activeDealsCount, openDisputesCount, pendingPeopleCount, verificationQueueCount, unpaidFeesCount, pendingInvoicesCount, activeAnnouncementsCount, activePromosCount, newApplicationsCount, overdueScheduleRows] = await Promise.all([
    prisma.organization.findMany({
      select: { subscriptionStatus: true, trialEndsAt: true, paidUntil: true, billingModel: true },
    }),
    prisma.p2pDeal.count({
      where: { status: { in: ["WAITING_SELLER", "OPEN_FOR_OFFERS", "COMPANY_SELECTED"] } },
    }),
    prisma.dealDispute.count({
      where: { status: { in: ["OPEN", "IN_REVIEW"] } },
    }),
    prisma.personAccount.count({ where: { verificationStatus: "PENDING" } }),
    prisma.personAccount.count({
      where: {
        OR: [
          { verificationStatus: "PENDING" },
          { verificationStatus: "NONE", passportPhotos: { some: {} } },
        ],
      },
    }),
    prisma.platformFeeAccrual.count({ where: { status: "UNPAID" } }),
    prisma.subscriptionInvoice.count({ where: { status: "PENDING" } }),
    countActiveAnnouncements(),
    prisma.promoCode.count({ where: { active: true } }).catch(() => 0),
    prisma.application.count({ where: { status: "NEW" } }),
    prisma.scheduleItem.findMany({
      where: {
        dueDate: { lt: today },
        contract: { status: "ACTIVE" },
      },
      select: { contractId: true, amount: true, paidAmount: true },
    }),
  ]);
  const overdueContractsCount = new Set(
    overdueScheduleRows.filter((s) => s.amount - s.paidAmount > 0).map((s) => s.contractId),
  ).size;

  const now = new Date();
  const urgentSubscriptionsCount = orgsForBilling.filter((o) => {
    const s = computeSubscriptionStatus(o, now).state;
    return s === "expiring_soon" || s === "expired";
  }).length;

  const badges: Record<string, number> = {
    "/admin/companies": orgsForBilling.length,
    "/admin/applications": newApplicationsCount,
    "/admin/payments": overdueContractsCount,
    "/admin/billing": pendingInvoicesCount + urgentSubscriptionsCount,
    "/admin/promos": activePromosCount,
    "/admin/deals": activeDealsCount,
    "/admin/disputes": openDisputesCount,
    "/admin/verification": verificationQueueCount,
    "/admin/people": pendingPeopleCount,
    "/admin/revenue": unpaidFeesCount,
    "/admin/announcements": activeAnnouncementsCount,
  };

  const userFooter = (
    <div className="border-t border-[#0f2d1e]/[0.07] p-3.5 text-xs dark:border-emerald-400/10">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg, #0e3627 0%, #19a957 100%)" }}
        >
          {admin.name.slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-1.5">
              <div className="truncate font-semibold text-[#0d2118] dark:text-white">{admin.name}</div>
              <Link
                href="/admin/system#security"
                title={admin.totpEnabled ? "2FA активна" : "Настроить 2FA (Google Authenticator)"}
                className={
                  "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold transition " +
                  (admin.totpEnabled
                    ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
                    : "bg-amber-100 text-amber-800 hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-300")
                }
              >
                {admin.totpEnabled ? "2FA ✓" : "2FA выкл"}
              </Link>
            </div>
            <div className="muted truncate">{admin.email}</div>
            <div className="mt-1">
              <span className="inline-flex rounded-full bg-emerald-100/90 px-2 py-0.5 text-[10px] font-semibold text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-200">
                {ADMIN_ROLE_LABEL[normalizeAdminRole(admin.role)]}
              </span>
            </div>
        </div>
      </div>
      <a
        href={siteUrl}
        {...(separateDomain ? { target: "_blank", rel: "noopener noreferrer" } : {})}
        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4faf6] px-3 py-2 text-xs font-semibold text-[#116b35] transition hover:bg-[#e7f5ec] dark:border-emerald-400/15 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-950"
      >
        Открыть сайт ГораСчёт ↗
      </a>
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <ThemeToggle />
        <form action={adminLogoutAction}>
          <button className="btn-sec btn-sm rounded-full">Выйти</button>
        </form>
      </div>
    </div>
  );

  const tab =
    "relative flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print hidden w-72 shrink-0 p-3 md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[#0f2d1e]/[0.07] bg-white/90 shadow-[0_10px_36px_rgba(15,45,30,0.07)] backdrop-blur-xl dark:border-emerald-400/15 dark:bg-[#101e19]/92">
          <Link href="/admin" className="group flex items-center gap-2.5 px-5 py-4">
            <img
              src="/icon.svg"
              alt=""
              className="h-9 w-9 shrink-0 rounded-xl transition-transform duration-300 group-hover:scale-105"
            />
            <div className="min-w-0">
              <div className="truncate text-base font-bold tracking-tight text-[#0d2118] dark:text-white">ГораСчёт</div>
              <div className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[#0e3627] px-2 py-0.5 text-[10px] font-bold tracking-wide text-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300">
                ★ Супер-админ
              </div>
            </div>
          </Link>
          <div className="flex-1 overflow-y-auto px-2.5 pb-4">
            <AdminNavLinks badges={badges} adminRole={admin.role} />
          </div>
          {userFooter}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 p-3 pb-0 md:hidden">
          <AdminMobileMenu>
            <AdminNavLinks badges={badges} adminRole={admin.role} />
            <div className="mt-3">{userFooter}</div>
          </AdminMobileMenu>
        </header>

        <main className="mx-auto max-w-7xl overflow-x-clip px-4 py-5 pb-24 sm:px-6 md:py-7 md:pb-10">
          {children}
        </main>

        <nav className="no-print fixed inset-x-3 bottom-3 z-20 md:hidden" aria-label="Быстрая навигация супер-админа">
          <div className="sber-pill grid grid-cols-5 rounded-[22px] px-1">
            <NavLink href="/admin" exact className={tab}>
              <span className="text-base leading-none">◎</span>Дашборд
            </NavLink>
            <NavLink href="/admin/companies" className={tab}>
              <span className="text-base leading-none">▣</span>Компании
            </NavLink>
            <NavLink href="/admin/deals" className={tab}>
              <span className="text-base leading-none">⇄</span>Сделки
            </NavLink>
            <NavLink href="/admin/people" className={tab}>
              <span className="text-base leading-none">☺</span>
              Паспорта
              {pendingPeopleCount > 0 && (
                <span className="absolute right-2.5 top-1.5 h-2 w-2 rounded-full bg-rose-600" />
              )}
            </NavLink>
            <NavLink href="/admin/revenue" className={tab}>
              <span className="text-base leading-none">₽</span>Доходы
            </NavLink>
          </div>
        </nav>
      </div>
    </div>
  );
}
