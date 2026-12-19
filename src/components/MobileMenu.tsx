"use client";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { SearchTriggerButton } from "./CommandPalette";

/**
 * Мобильное меню-плашка в шапке кабинета (стиль Сбер 2026).
 * Закрывается при переходе на другую страницу, при нажатии на любую ссылку внутри
 * (в том числе на текущую страницу), по нажатию на затемнённый фон и по Escape.
 */
export function MobileMenu({ children, headerExtra }: { children: ReactNode; headerExtra?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const path = usePathname();
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  // Смена маршрута — закрываем меню.
  useEffect(() => {
    setOpen(false);
  }, [path]);

  // Escape и блокировка прокрутки страницы, пока меню открыто.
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

  // Нажатие на любую ссылку внутри меню закрывает его (даже если адрес не меняется).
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
      <div className="relative overflow-hidden rounded-[22px] border border-white/65 bg-white/75 shadow-[0_6px_24px_rgba(15,45,30,0.08)] backdrop-blur-xl backdrop-saturate-150 dark:border-emerald-300/15 dark:bg-[#0d1f17]/75 dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)]">
        <div className="flex items-center justify-between px-4 py-2.5">
          <span className="flex items-center gap-2 font-bold tracking-tight text-[#0d2118] dark:text-white">
            <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg" /> ГораСчёт
          </span>
          <div className="flex items-center gap-1.5">
            {headerExtra}
            <SearchTriggerButton compact />
            <button
              type="button"
              aria-expanded={open}
            aria-controls={panelId}
            onClick={() => setOpen((v) => !v)}
            className="btn-sec btn-sm rounded-full px-3.5"
          >
            {open ? "Закрыть" : "Меню"}
            </button>
          </div>
        </div>
        {open && (
          <div
            id={panelId}
            onClick={onMenuClick}
            className="max-h-[calc(100dvh-11rem)] overflow-y-auto overscroll-contain border-t bg-white/40 backdrop-blur-2xl backdrop-saturate-150 dark:bg-[#0d1f17]/30 border-[#0f2d1e]/[0.06] px-2.5 pb-2 pt-2.5 animate-enter dark:border-emerald-400/10"
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
