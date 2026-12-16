import Link from "next/link";
import { ThemeToggle } from "./ThemeToggle";

export function PublicHeader() {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200/70 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-950/80">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link href="/" className="flex items-center gap-2 font-semibold text-brand-800 dark:text-brand-300"><img src="/icon.svg" alt="" className="h-8 w-8" /> Горасчёт</Link>
        <nav className="flex items-center gap-2 text-sm">
          <Link href="/kalkulyator" className="hidden rounded-lg px-2 py-1 text-slate-600 hover:text-slate-900 sm:block dark:text-slate-300">Калькулятор</Link>
          <Link href="/developers" className="hidden rounded-lg px-2 py-1 text-slate-600 hover:text-slate-900 sm:block dark:text-slate-300">API</Link>
          <ThemeToggle />
          <Link href="/login" className="btn-sec btn-sm">Войти</Link>
        </nav>
      </div>
    </header>
  );
}
