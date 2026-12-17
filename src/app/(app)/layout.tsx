import Link from "next/link";
import { requireUser, isSuperAdmin } from "@/lib/auth";
import { navFor, NavLinks } from "@/components/Nav";
import { NavLink } from "@/components/NavLink";
import { ThemeToggle } from "@/components/ThemeToggle";
import { effectiveStatus, daysLeft, STATUS_LABEL } from "@/lib/subscription";
import { ROLE_LABEL, inboxScope } from "@/lib/access";
import { prisma } from "@/lib/db";
import { logoutAction } from "../(auth)/actions";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const u = await requireUser();
  const items = navFor(u.role, isSuperAdmin(u));
  const unread = u.role === "CASHIER" ? 0 : await prisma.clientMessage.count({ where: { fromClient: true, readAt: null, client: inboxScope(u) } });
  const badges = { "/inbox": unread };
  const st = effectiveStatus(u.org);
  const left = daysLeft(u.org);
  const banner =
    st === "EXPIRED" || st === "BLOCKED"
      ? { tone: "bg-rose-600", text: STATUS_LABEL[st] + ": доступны просмотр и выгрузка данных. Для продления обратитесь к администратору." }
      : st === "TRIAL"
        ? { tone: "bg-amber-500", text: "Пробный период: осталось " + left + " дн." }
        : left !== null && left <= 5
          ? { tone: "bg-amber-500", text: "Подписка заканчивается через " + left + " дн." }
          : null;
  const userBox = (
    <div className="border-t border-slate-200 p-3 text-xs dark:border-slate-800">
      <div className="flex items-center gap-2">
        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800 dark:bg-brand-900/60 dark:text-brand-200">{u.name.slice(0, 1).toUpperCase()}</div>
        <div className="min-w-0">
          <div className="truncate font-medium">{u.name}</div>
          <div className="muted truncate">{ROLE_LABEL[u.role]} · {u.org.name}</div>
        </div>
      </div>
      <div className="mt-3 flex items-center justify-between gap-2">
        <ThemeToggle />
        <form action={logoutAction}><button className="btn-sec btn-sm">Выйти</button></form>
      </div>
    </div>
  );
  const tab = "flex flex-col items-center gap-0.5 py-2 text-[11px] text-slate-500 transition active:scale-95 aria-[current=page]:text-brand-700 dark:aria-[current=page]:text-brand-300";
  return (
    <div className="min-h-screen md:flex">
      <aside className="no-print hidden w-64 shrink-0 flex-col border-r border-slate-200 bg-white/80 backdrop-blur md:sticky md:top-0 md:flex md:h-screen dark:border-slate-800 dark:bg-slate-900/80">
        <Link href="/dashboard" className="flex items-center gap-2 px-5 py-4 font-semibold text-brand-800 dark:text-brand-300">
          <img src="/icon.svg" alt="" className="h-8 w-8" /> Горасчёт
        </Link>
        <div className="flex-1 overflow-y-auto px-2 pb-4"><NavLinks items={items} badges={badges} /></div>
        {userBox}
      </aside>
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/85 backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-900/85" style={{ paddingTop: "env(safe-area-inset-top)" }}>
          <details className="menu">
            <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3">
              <span className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-300"><img src="/icon.svg" alt="" className="h-7 w-7" /> Горасчёт</span>
              <span className="btn-sec btn-sm">Меню</span>
            </summary>
            <div className="max-h-[78vh] overflow-y-auto border-t border-slate-100 px-2 pb-2 pt-2 dark:border-slate-800">
              <NavLinks items={items} badges={badges} />
              {userBox}
            </div>
          </details>
        </header>
        {banner && <div className={"no-print px-4 py-2 text-center text-sm text-white " + banner.tone}>{banner.text}</div>}
        <main className="page-enter mx-auto max-w-6xl p-4 pb-28 sm:p-6 md:pb-10">{children}</main>
        <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200 bg-white/90 backdrop-blur md:hidden dark:border-slate-800 dark:bg-slate-900/90" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <NavLink href="/dashboard" className={tab}><span className="text-lg">◎</span>Главная</NavLink>
          <NavLink href="/contracts" className={tab}><span className="text-lg">▤</span>Договоры</NavLink>
          {u.role === "COLLECTOR" ? (
            <NavLink href="/inbox" className={tab}><span className="text-lg">✎</span>Обращения</NavLink>
          ) : (
            <Link href="/payments/new" className="-mt-5 flex flex-col items-center"><span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-700 text-2xl text-white shadow-lg shadow-brand-900/30 transition active:scale-90">+</span><span className="mt-0.5 text-[11px] text-slate-500">Оплата</span></Link>
          )}
          <NavLink href="/debtors" className={tab}><span className="text-lg">⚑</span>Должники</NavLink>
          <NavLink href="/clients" className={tab}><span className="text-lg">☺</span>Клиенты</NavLink>
        </nav>
      </div>
    </div>
  );
}
