import Link from "next/link";
import { requireUser } from "@/lib/auth";
import { navFor, NavLinks } from "@/components/Nav";
import { NavLink } from "@/components/NavLink";
import { MobileMenu } from "@/components/MobileMenu";
import { ThemeToggle } from "@/components/ThemeToggle";
import { computeSubscriptionStatus, getPlanLimits } from "@/lib/billing";
import { formatDate } from "@/lib/dates";
import { ROLE_LABEL, inboxScope } from "@/lib/access";
import { prisma } from "@/lib/db";
import { logoutAction } from "../(auth)/actions";
import { getActiveAnnouncements } from "@/lib/announcements";
import { SystemBanners } from "@/components/SystemBanners";
import { getFeatureFlags } from "@/lib/featureFlags";
import { MaintenanceScreen } from "@/components/MaintenanceScreen";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const [u, flags] = await Promise.all([requireUser(), getFeatureFlags()]);
  if (flags.maintenanceMode && !u.impersonatedBy) {
    return <MaintenanceScreen message={flags.maintenanceMessage} />;
  }
  const items = navFor(u.role);
  const [unread, openExchange, planLimits, pendingInvoices, announcements] = await Promise.all([
    u.role === "CASHIER" ? Promise.resolve(0) : prisma.clientMessage.count({ where: { fromClient: true, readAt: null, client: inboxScope(u) } }),
    u.role === "OWNER" || u.role === "MANAGER" ? prisma.p2pDeal.count({ where: { status: "OPEN_FOR_OFFERS" } }) : Promise.resolve(0),
    getPlanLimits(u.org.plan),
    u.role === "OWNER" ? prisma.subscriptionInvoice.count({ where: { orgId: u.orgId, status: "PENDING" } }) : Promise.resolve(0),
    getActiveAnnouncements("COMPANIES"),
  ]);
  const badges = { "/inbox": unread, "/exchange": openExchange };
  const sub = computeSubscriptionStatus(u.org);
  const pendingNote = pendingInvoices > 0 ? " Ожидает оплаты счетов: " + pendingInvoices + "." : "";
  const banner =
    sub.state === "expired"
      ? {
          tone: "bg-rose-600",
          text:
            "Срок действия тарифа «" +
            planLimits.name +
            "» истёк" +
            (sub.endsAt ? " " + formatDate(sub.endsAt) : "") +
            ". Обратитесь к администратору для продления подписки." +
            pendingNote,
          showLink: u.role === "OWNER",
        }
      : sub.state === "expiring_soon"
        ? {
            tone: "bg-amber-600",
            text:
              (sub.isTrial ? "Пробный период по тарифу «" : "Подписка по тарифу «") +
              planLimits.name +
              "» заканчивается через " +
              (sub.daysLeft ?? 0) +
              " дн." +
              (sub.endsAt ? " (до " + formatDate(sub.endsAt) + ")" : "") +
              ". Свяжитесь с поддержкой или продлите тариф, чтобы сохранить доступ ко всем функциям." +
              pendingNote,
            showLink: u.role === "OWNER",
          }
        : sub.state === "trial"
          ? {
              tone: "bg-[#0e3627]",
              text: "Пробный период («" + planLimits.name + "»): осталось " + (sub.daysLeft ?? 0) + " дн.",
              showLink: false,
            }
          : null;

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
        <form action={logoutAction}><button className="btn-sec btn-sm rounded-full">Выйти</button></form>
      </div>
    </div>
  );

  const tab =
    "flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium text-[#567164] transition active:scale-95 aria-[current=page]:font-semibold aria-[current=page]:text-[#148f47] dark:text-emerald-100/55 dark:aria-[current=page]:text-emerald-300";

  const impersonationBar = u.impersonatedBy ? (
    <div className="no-print sticky top-0 z-50 flex flex-wrap items-center justify-between gap-2 bg-rose-600 px-4 py-2.5 text-xs font-semibold text-white shadow-md">
      <div className="flex items-center gap-2">
        <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-white/20 text-[11px] font-bold">!</span>
        <span>
          Режим поддержки: вход в компанию «{u.org.name}» от имени {u.impersonatedBy.adminEmail}
        </span>
      </div>
      <form method="POST" action="/api/support/impersonate/exit">
        <button
          type="submit"
          className="rounded-xl bg-white px-3 py-1 text-xs font-bold text-rose-700 shadow-sm transition hover:bg-rose-50"
        >
          Выйти из режима поддержки
        </button>
      </form>
    </div>
  ) : null;

  return (
    <div className="min-h-screen flex flex-col">
      {impersonationBar}
      <div className="flex-1 md:flex">
      <aside className="no-print hidden w-72 shrink-0 p-3 md:sticky md:top-0 md:flex md:h-screen">
        <div className="flex h-full w-full flex-col overflow-hidden rounded-[28px] border border-[#0f2d1e]/[0.06] bg-white/88 shadow-[0_10px_36px_rgba(15,45,30,0.06)] backdrop-blur-xl dark:border-emerald-400/12 dark:bg-[#121f1a]/90">
          <Link href="/dashboard" className="group flex items-center gap-2.5 px-5 py-4 font-bold tracking-tight text-[#0d2118] dark:text-white">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl transition-transform duration-300 group-hover:scale-105" />
            <span className="text-base">ГораСчёт</span>
          </Link>
          <div className="flex-1 overflow-y-auto px-2.5 pb-4">
            <NavLinks items={items} badges={badges} />
          </div>
          {userBox}
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header
          className="no-print sticky top-0 z-40 px-3 pt-2.5 md:hidden"
          style={{ paddingTop: "max(0.625rem, env(safe-area-inset-top))" }}
        >
          <MobileMenu>
            <NavLinks items={items} badges={badges} />
            {userBox}
          </MobileMenu>
        </header>

        {banner && (
          <div className={"no-print mx-3 mt-2 flex flex-wrap items-center justify-center gap-2 rounded-2xl px-4 py-2 text-center text-xs font-medium text-white shadow-sm md:mx-6 md:mt-3 " + banner.tone}>
            <span>{banner.text}</span>
            {banner.showLink && (
              <Link href="/settings#subscription" className="underline underline-offset-2 font-semibold hover:opacity-90">
                Счета и подписка →
              </Link>
            )}
          </div>
        )}

        {announcements.length > 0 && <SystemBanners banners={announcements} className="mx-3 mt-2 md:mx-6 md:mt-3" />}

        <main className="page-enter mx-auto max-w-6xl p-4 pb-28 sm:p-6 md:pb-10">{children}</main>

        <nav
          className="no-print fixed inset-x-3 bottom-3 z-30 grid grid-cols-5 rounded-[26px] border border-[#0f2d1e]/[0.08] bg-white/92 px-1 shadow-[0_12px_32px_rgba(15,45,30,0.14)] backdrop-blur-xl md:hidden dark:border-emerald-400/15 dark:bg-[#121f1a]/92"
          style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        >
          <NavLink href="/dashboard" className={tab}><span className="text-base">◎</span>Главная</NavLink>
          <NavLink href="/clients" className={tab}><span className="text-base">☺</span>Клиенты</NavLink>
          {u.role === "COLLECTOR" ? (
            <NavLink href="/inbox" className={tab}><span className="text-base">✎</span>Обращения</NavLink>
          ) : (
            <Link href="/payments/new" className="-mt-5 flex flex-col items-center">
              <span
                className="flex h-12 w-12 items-center justify-center rounded-2xl text-2xl font-bold text-white shadow-[0_8px_20px_rgba(25,185,101,0.45)] transition active:scale-90"
                style={{ background: "linear-gradient(135deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" }}
              >
                +
              </span>
              <span className="mt-0.5 text-[10px] font-medium text-[#567164] dark:text-emerald-100/65">Оплата</span>
            </Link>
          )}
          <NavLink href="/contracts" className={tab}><span className="text-base">▤</span>Договоры</NavLink>
          {u.role === "OWNER" || u.role === "MANAGER" ? (
            <NavLink href="/exchange" className={tab + " relative"}>
              <span className="relative text-base">
                ⇄
                {openExchange > 0 && (
                  <span className="absolute -right-3 -top-1.5 rounded-full bg-rose-600 px-1.5 py-0.5 text-[9px] font-bold leading-none text-white shadow-sm">
                    {openExchange}
                  </span>
                )}
              </span>
              Мурабаха
            </NavLink>
          ) : (
            <NavLink href="/debtors" className={tab}><span className="text-base">⚑</span>Должники</NavLink>
          )}
        </nav>
      </div>
      </div>
    </div>
  );
}
