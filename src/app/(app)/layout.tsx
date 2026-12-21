import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { navFor, NavLinks } from "@/components/Nav";
import { NavLink } from "@/components/NavLink";
import { MobileMenu } from "@/components/MobileMenu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { CommandPalette, SearchTriggerButton } from "@/components/CommandPalette";
import { NotificationBell } from "@/components/NotificationBell";
import { RecentItemsList } from "@/components/RecentItems";
import { ActingOrgBanner, CompanySwitcher } from "@/components/CompanySwitcher";
import { ROLE_LABEL } from "@/lib/access";
import { LogoutButton } from "@/components/LogoutButton";
import { OfflineSyncProvider } from "@/components/OfflineSyncProvider";
import { PwaNativeFeel } from "@/components/pwa/PwaNativeFeel";
import { CalculatorIcon, UsersIcon } from "@/components/NavIcon";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const items = navFor(u.role);

  const userBox = (
    <div className="border-t border-[#0f2d1e]/[0.07] p-3.5 text-xs dark:border-emerald-400/10">
      <div className="flex items-center gap-2.5">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl text-sm font-bold text-white shadow-sm"
          style={{ background: "linear-gradient(135deg, #21a038 0%, #12b5a6 100%)" }}
        >
          {u.name.slice(0, 1).toUpperCase()}
        </div>
        <div className="min-w-0">
          <div className="truncate font-semibold text-[#0f241b] dark:text-white">{u.name}</div>
          <div className="muted truncate">{ROLE_LABEL[u.role]} · {u.org.name}</div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <ThemeToggle />
        <LogoutButton />
      </div>
    </div>
  );

  const tab =
    "flex flex-col items-center gap-0.5 py-2 text-[11px] font-medium whitespace-nowrap text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  return (
    <div className="min-h-screen flex flex-col">
      <CommandPalette role={u.role} navItems={items} />
      <OfflineSyncProvider orgId={u.orgId} />
      <PwaNativeFeel />
      <div className="flex-1 md:flex">
        <aside className="no-print hidden w-72 shrink-0 p-3 md:sticky md:top-0 md:flex md:h-screen">
          <div className="flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[#0f2d1e]/[0.06] bg-white/88 shadow-[0_10px_36px_rgba(15,45,30,0.06)] backdrop-blur-xl dark:border-emerald-400/12 dark:bg-[#121f1a]/90">
            <div className="flex items-center justify-between gap-2 px-4 py-3.5">
              <Link href="/dashboard" prefetch={true} className="group flex items-center gap-2.5 font-bold tracking-tight text-[#0d2118] dark:text-white">
                <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl transition-transform duration-300 group-hover:scale-105" />
                <span className="text-[18px] leading-none">ГораСчёт</span>
              </Link>
              <NotificationBell userId={u.id} orgId={u.orgId} canManageSettings={u.role === "OWNER"} />
            </div>
            {u.isMasterOwner && (
              <div className="px-3 pb-2">
                <CompanySwitcher
                  isMasterOwner={u.isMasterOwner}
                  activeOrgId={u.orgId}
                  activeOrgName={u.org.name}
                  isActingInOtherOrg={u.isActingInOtherOrg}
                />
              </div>
            )}
            <SearchTriggerButton />
            <div className="flex-1 overflow-y-auto px-2.5 pb-4">
              <RecentItemsList />
              <NavLinks items={items} />
            </div>
            {userBox}
          </div>
        </aside>

        <div className="min-w-0 flex-1">
          <header
            className="no-print sticky top-0 z-40 px-3 pt-2.5 md:hidden"
            style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
          >
            <MobileMenu headerExtra={<NotificationBell userId={u.id} orgId={u.orgId} canManageSettings={u.role === "OWNER"} compact />}>
              {u.isMasterOwner && (
                <CompanySwitcher
                  isMasterOwner={u.isMasterOwner}
                  activeOrgId={u.orgId}
                  activeOrgName={u.org.name}
                  isActingInOtherOrg={u.isActingInOtherOrg}
                  compact
                />
              )}
              <RecentItemsList />
              <NavLinks items={items} />
              {userBox}
            </MobileMenu>
          </header>

          <main className="mx-auto max-w-6xl p-4 pb-28 sm:p-6 md:pb-10">
            {u.isActingInOtherOrg && (
              <ActingOrgBanner
                isMasterOwner={u.isMasterOwner}
                isActingInOtherOrg={u.isActingInOtherOrg}
                activeOrgId={u.orgId}
                activeOrgName={u.org.name}
                homeOrgName={u.homeOrgName}
              />
            )}
            {children}
          </main>

          <nav
            className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-white/60 bg-white/65 px-1 shadow-[0_10px_30px_rgba(13,33,24,0.12)] backdrop-blur-xl backdrop-saturate-150 md:hidden dark:border-emerald-300/15 dark:bg-[#0d1f17]/65"
            style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
          >
            <NavLink href="/dashboard" className={tab}><span className="text-[18px] leading-none">◎︎</span>Главная</NavLink>
            <NavLink href="/clients" className={tab}><span className="flex h-[18px] items-center leading-none"><UsersIcon className="h-[20px] w-[20px]" /></span>Клиенты</NavLink>
            {u.role === "COLLECTOR" ? (
              <NavLink href="/debtors?tab=call" className={tab}><span className="text-[18px] leading-none">✆</span>Обзвон</NavLink>
            ) : (
              <Link href="/payments" prefetch={true} className="-mt-5 flex flex-col items-center">
                <span
                  className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-[0_8px_20px_rgba(25,185,101,0.45)] transition active:scale-90"
                  style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
                >
                  +
                </span>
                <span className="mt-0.5 whitespace-nowrap text-[11px] font-medium text-[#567164] dark:text-emerald-100/65">Платежи</span>
              </Link>
            )}
            <NavLink href="/contracts" className={tab}><span className="text-[18px] leading-none">▤︎</span>Договоры</NavLink>
            <NavLink href="/calculator" className={tab}><span className="flex h-[18px] items-center leading-none"><CalculatorIcon className="h-[20px] w-[20px]" /></span>Калькулятор</NavLink>
          </nav>
        </div>
      </div>
    </div>
  );
}
