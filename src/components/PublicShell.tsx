import type { ReactNode } from "react";
import { ThemeToggle } from "./ThemeToggle";

export function PublicShell({ org, children }: { org: string; children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white/80 backdrop-blur dark:border-slate-800 dark:bg-slate-900/80">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <span className="font-semibold">{org}</span>
          <ThemeToggle />
        </div>
      </header>
      <main className="page-enter mx-auto max-w-3xl p-4 sm:p-6">{children}</main>
      <footer className="muted pb-8 text-center text-xs">Рассрочка без процентов и штрафов · Горасчёт</footer>
    </div>
  );
}
