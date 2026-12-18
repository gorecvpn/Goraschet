import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function PublicShell({ org, children }: { org: string; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="sber-pill mx-auto flex max-w-3xl items-center justify-between gap-3 px-4 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-7 w-7 shrink-0 rounded-lg" />
            <span className="truncate font-bold tracking-tight text-[#0d2118] dark:text-white">{org}</span>
          </div>
          <ThemeToggle />
        </div>
      </header>
      <main className="page-enter mx-auto w-full max-w-3xl flex-1 p-4 sm:p-6">{children}</main>
      <footer className="mt-12 rounded-t-[28px] bg-[#161b1d] px-4 py-7 text-center text-xs text-slate-400">
        <div className="mx-auto max-w-3xl">Рассрочка без процентов и штрафов · ГораСчёт</div>
      </footer>
    </div>
  );
}
