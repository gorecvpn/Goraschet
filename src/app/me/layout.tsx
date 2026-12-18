import Link from "next/link";
import { getCurrentPerson } from "@/lib/personAuth";
import { formatPublicId } from "@/lib/p2p";
import { ThemeToggle } from "@/components/ThemeToggle";
import { personLogoutAction } from "./actions";
import { getActiveAnnouncements } from "@/lib/announcements";
import { SystemBanners } from "@/components/SystemBanners";
import { getFeatureFlags } from "@/lib/featureFlags";
import { FeatureDisabledNotice, MaintenanceScreen } from "@/components/MaintenanceScreen";

export const dynamic = "force-dynamic";

export default async function MeLayout({ children }: { children: React.ReactNode }) {
  const flags = await getFeatureFlags();
  if (flags.maintenanceMode) {
    return <MaintenanceScreen message={flags.maintenanceMessage} />;
  }
  if (!flags.meCabinetEnabled) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-12">
        <FeatureDisabledNotice
          title="Кабинет /me временно недоступен"
          message="Кабинет покупателей и продавцов временно отключён администратором платформы ГораСчёт. Пожалуйста, попробуйте позже."
          backHref="/"
          backLabel="На главную"
        />
      </div>
    );
  }
  const person = await getCurrentPerson();
  const announcements = person ? await getActiveAnnouncements("ME") : [];

  return (
    <div className="flex min-h-screen flex-col overflow-x-hidden">
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="sber-pill mx-auto flex max-w-4xl items-center justify-between gap-2 px-3.5 py-2 sm:px-4">
          <Link href={person ? "/me" : "/"} className="flex min-w-0 items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-7 w-7 shrink-0 rounded-lg" />
            <div className="min-w-0">
              <span className="block truncate text-sm font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-base">
                ГораСчёт
              </span>
              <span className="muted hidden text-[10px] font-medium sm:block">Сделка Мурабаха · Покупатель и продавец</span>
            </div>
          </Link>

          {person ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                href="/me"
                className="hidden rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-[#138a40] tabular-nums dark:bg-emerald-400/15 dark:text-emerald-300 sm:inline-flex"
              >
                ID {formatPublicId(person.publicId)}
              </Link>
              <Link href="/me?tab=profile" className="btn rounded-full px-3.5 py-1.5 text-xs">
                Профиль
              </Link>
              <div className="hidden sm:block">
                <ThemeToggle />
              </div>
              <form action={personLogoutAction}>
                <button className="btn-sec btn-sm rounded-full text-xs">Выйти</button>
              </form>
            </div>
          ) : (
            <div className="flex items-center gap-1.5">
              <ThemeToggle />
              <Link href="/login" className="btn-sec btn-sm rounded-full text-xs">
                Компаниям
              </Link>
            </div>
          )}
        </div>
      </header>

      {announcements.length > 0 && (
        <div className="mx-auto w-full max-w-4xl px-3 pt-4 sm:px-5">
          <SystemBanners banners={announcements} />
        </div>
      )}

      <main className="page-enter mx-auto w-full max-w-4xl flex-1 px-3 py-5 pb-24 sm:px-5 sm:py-7 md:pb-10">
        {children}
      </main>

      {person && (
        <nav
          className="no-print fixed inset-x-3 bottom-3 z-30 md:hidden"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <div className="sber-pill mx-auto grid max-w-md grid-cols-4 items-center px-1 py-1.5 text-center text-[11px] font-semibold">
            <Link href="/me?tab=buy" className="flex flex-col items-center gap-0.5 py-1 text-[#355245] dark:text-emerald-100/80">
              <span className="text-base">🛍</span>
              <span>Покупки</span>
            </Link>
            <Link href="/me/buy" className="flex flex-col items-center gap-0.5 py-1 text-[#148f47] dark:text-emerald-300">
              <span className="text-base">＋</span>
              <span>Покупаю</span>
            </Link>
            <Link href="/me?tab=sell" className="flex flex-col items-center gap-0.5 py-1 text-[#355245] dark:text-emerald-100/80">
              <span className="text-base">🏷</span>
              <span>Продаю</span>
            </Link>
            <Link href="/me?tab=profile" className="flex flex-col items-center gap-0.5 py-1 text-[#355245] dark:text-emerald-100/80">
              <span className="text-base">☺</span>
              <span>Профиль</span>
            </Link>
          </div>
        </nav>
      )}
    </div>
  );
}
