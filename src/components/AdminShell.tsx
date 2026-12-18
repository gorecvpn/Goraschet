"use client";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { NavLink } from "./NavLink";
import { canAccessAdminPath } from "@/lib/adminRbac";

export type AdminNavItem = {
  href: string;
  label: string;
  icon: string;
  group: string;
  exact?: boolean;
  badgeTone?: "emerald" | "rose" | "amber";
};

export const ADMIN_NAV: AdminNavItem[] = [
  { href: "/admin", label: "Дашборд", icon: "◎", group: "Обзор", exact: true },
  { href: "/admin/companies", label: "Компании", icon: "▣", group: "Платформа", badgeTone: "emerald" },
  { href: "/admin/billing", label: "Тарифы и биллинг", icon: "◈", group: "Платформа", badgeTone: "amber" },
  { href: "/admin/promos", label: "Промокоды и партнёры", icon: "✦", group: "Платформа", badgeTone: "emerald" },
  { href: "/admin/revenue", label: "Доходы и комиссии", icon: "₽", group: "Платформа", badgeTone: "amber" },
  { href: "/admin/deals", label: "Сделки Мурабаха", icon: "⇄", group: "Сделки и люди", badgeTone: "emerald" },
  { href: "/admin/disputes", label: "Споры", icon: "⚖", group: "Сделки и люди", badgeTone: "rose" },
  { href: "/admin/verification", label: "На проверке", icon: "✓", group: "Сделки и люди", badgeTone: "rose" },
  { href: "/admin/people", label: "Физлица и паспорта", icon: "☺", group: "Сделки и люди", badgeTone: "rose" },
  { href: "/admin/contracts", label: "Договоры и заявки", icon: "▤", group: "Сделки и люди" },
  { href: "/admin/entities", label: "База и финансы", icon: "◇", group: "Платформа" },
  { href: "/admin/announcements", label: "Баннеры", icon: "⚑", group: "Администрирование", badgeTone: "emerald" },
  { href: "/admin/users", label: "Пользователи", icon: "♟", group: "Администрирование" },
  { href: "/admin/audit", label: "Аудит", icon: "☰", group: "Администрирование" },
  { href: "/admin/system", label: "Система и бэкапы", icon: "⚙", group: "Администрирование" },
];

const BADGE_CLASS = {
  emerald: "bg-[#e3f7eb] text-[#116b35] dark:bg-emerald-900/60 dark:text-emerald-300",
  rose: "bg-rose-600 text-white shadow-sm",
  amber: "bg-amber-500 text-white shadow-sm",
};

export function AdminNavLinks({ badges = {}, adminRole }: { badges?: Record<string, number>; adminRole?: string | null }) {
  const visibleNav = adminRole ? ADMIN_NAV.filter((i) => canAccessAdminPath(adminRole, i.href)) : ADMIN_NAV;
  const groups = [...new Set(visibleNav.map((i) => i.group))];
  return (
    <nav className="flex flex-col gap-3.5" aria-label="Навигация панели администратора">
      {groups.map((g) => (
        <div key={g}>
          <div className="px-3.5 pb-1.5 text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
            {g}
          </div>
          <div className="flex flex-col gap-0.5">
            {visibleNav.filter((i) => i.group === g).map((n) => {
              const count = badges[n.href] ?? 0;
              const tone = n.badgeTone ?? "emerald";
              return (
                <NavLink key={n.href} href={n.href} exact={n.exact}>
                  <span
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-emerald-500/[0.08] text-sm text-[#148f47] transition-colors dark:bg-emerald-400/10 dark:text-emerald-300"
                    aria-hidden
                  >
                    {n.icon}
                  </span>
                  <span className="truncate">{n.label}</span>
                  {count > 0 && (
                    <span className={"ml-auto rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums " + BADGE_CLASS[tone]}>
                      {count}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}

export function AdminMobileMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setOpen(false);
  }, [path]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const body = document.body;
    const prevOverflow = body.style.overflow;
    const prevPadding = body.style.paddingRight;
    const gap = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = "hidden";
    if (gap > 0) body.style.paddingRight = gap + "px";
    return () => {
      document.removeEventListener("keydown", onKey);
      body.style.overflow = prevOverflow;
      body.style.paddingRight = prevPadding;
    };
  }, [open]);

  const onMenuClick = (e: MouseEvent<HTMLDivElement>) => {
    const a = (e.target as HTMLElement).closest("a");
    if (a && rootRef.current?.contains(a)) setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      {open && (
        <div
          aria-hidden
          onClick={() => setOpen(false)}
          className="fixed inset-0 -z-10 bg-[#06160f]/35 backdrop-blur-[2px] animate-fade dark:bg-black/55"
        />
      )}
      <div className="sber-pill relative overflow-hidden rounded-[22px]">
        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <img src="/icon.svg" alt="" className="h-7 w-7 shrink-0 rounded-lg" />
            <span className="truncate font-bold tracking-tight text-[#0d2118] dark:text-white">ГораСчёт</span>
            <span className="shrink-0 rounded-full bg-[#0e3627] px-2 py-0.5 text-[10px] font-bold text-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300">
              Супер-админ
            </span>
          </div>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="btn-sec btn-sm shrink-0 rounded-full px-3.5"
          >
            {open ? "Закрыть" : "Меню"}
          </button>
        </div>
        {open && (
          <div
            id={panelId}
            onClick={onMenuClick}
            className="max-h-[calc(100dvh-10rem)] overflow-y-auto overscroll-contain border-t border-[#0f2d1e]/[0.06] px-2.5 pb-2.5 pt-2.5 animate-enter dark:border-emerald-400/10"
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
