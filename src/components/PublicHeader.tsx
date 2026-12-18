import Link from "next/link";
import { ThemeToggle } from "./ThemeToggle";

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-30 px-3 pt-3 sm:px-4 sm:pt-4">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 sm:gap-3">
        <Link
          href="/"
          className="sber-pill group flex items-center gap-2.5 px-3 py-2 pr-4 transition-transform duration-200 hover:-translate-y-0.5"
        >
          <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg transition-transform duration-300 group-hover:scale-105" />
          <span className="text-sm font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-base">Горасчёт</span>
        </Link>

        <nav className="sber-pill hidden items-center gap-1 px-2 py-1.5 text-sm md:flex">
          <Link href="/#features" className="rounded-full px-3.5 py-1.5 font-medium text-[#355245] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/80 dark:hover:bg-emerald-900/40 dark:hover:text-white">
            Возможности
          </Link>
          <Link href="/#plans" className="rounded-full px-3.5 py-1.5 font-medium text-[#355245] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/80 dark:hover:bg-emerald-900/40 dark:hover:text-white">
            Тарифы
          </Link>
          <Link href="/me" className="rounded-full px-3.5 py-1.5 font-semibold text-[#138a40] transition hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-900/40">
            Покупателям
          </Link>
          <Link href="/kalkulyator" className="rounded-full px-3.5 py-1.5 font-medium text-[#355245] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/80 dark:hover:bg-emerald-900/40 dark:hover:text-white">
            Калькулятор
          </Link>
          <Link href="/developers" className="rounded-full px-3.5 py-1.5 font-medium text-[#355245] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/80 dark:hover:bg-emerald-900/40 dark:hover:text-white">
            API
          </Link>
        </nav>

        <div className="sber-pill flex items-center gap-1.5 p-1.5">
          <div className="hidden sm:block"><ThemeToggle /></div>
          <Link href="/me" className="btn-sec rounded-full px-3 py-1.5 text-xs sm:px-4 sm:py-2 sm:text-sm md:hidden">
            Купить / Продать
          </Link>
          <Link href="/login" className="btn rounded-full px-4 py-1.5 text-xs sm:px-5 sm:py-2 sm:text-sm">
            Войти
          </Link>
        </div>
      </div>
    </header>
  );
}
