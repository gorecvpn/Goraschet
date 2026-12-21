"use client";

import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import Link from "next/link";

export interface AppNavigationValue {
  onNavigate?: (href: string) => void;
  activeHref?: string;
}

const AppNavigationContext = createContext<AppNavigationValue | null>(null);

export function AppNavigationProvider({
  onNavigate,
  activeHref,
  children,
}: AppNavigationValue & { children: ReactNode }) {
  return (
    <AppNavigationContext.Provider value={{ onNavigate, activeHref }}>
      {children}
    </AppNavigationContext.Provider>
  );
}

export function useAppNavigate(): ((href: string) => void) | null {
  return useContext(AppNavigationContext)?.onNavigate ?? null;
}

export function useAppActiveHref(): string | null {
  return useContext(AppNavigationContext)?.activeHref ?? null;
}

export function isInterceptableHref(href: string): boolean {
  return href.startsWith("/") && !href.startsWith("/api/") && !href.startsWith("//");
}

export function AppLink({
  href,
  onClick,
  ...rest
}: ComponentProps<typeof Link>) {
  const nav = useAppNavigate();
  const hrefStr = typeof href === "string" ? href : null;

  return (
    <Link
      href={href}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (!nav || !hrefStr || !isInterceptableHref(hrefStr)) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        nav(hrefStr);
      }}
      {...rest}
    />
  );
}
