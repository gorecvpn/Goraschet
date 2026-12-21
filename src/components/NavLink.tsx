"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { isInterceptableHref, useAppActiveHref, useAppNavigate } from "@/components/AppNavigationContext";

export function NavLink({ href, children, className = "nav-link", exact = false }: { href: string; children: ReactNode; className?: string; exact?: boolean }) {
  const pathname = usePathname();
  const appActive = useAppActiveHref();
  const appNav = useAppNavigate();
  const path = appActive ?? pathname;
  const active = exact ? path === href : path === href || path.startsWith(href + "/");
  return (
    <Link
      href={href}
      prefetch={true}
      className={className}
      aria-current={active ? "page" : undefined}
      onClick={(e) => {
        // На всякий случай закрываем родительское <details>-меню при переходе.
        e.currentTarget.closest("details")?.removeAttribute("open");
        if (appNav && isInterceptableHref(href) && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0) {
          e.preventDefault();
          appNav(href);
        }
      }}
    >
      {children}
    </Link>
  );
}
