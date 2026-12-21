"use client";
import Link from "next/link";
import { isInterceptableHref, useAppNavigate } from "@/components/AppNavigationContext";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";

/** Общие элементы удобной мобильной раскладки списков (поиск + фильтр + сортировка, лента вкладок, строки, меню ⋮). */

export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="relative block min-w-0 flex-1">
      <svg viewBox="0 0 24 24" className="pointer-events-none absolute left-3.5 top-1/2 size-[18px] -translate-y-1/2 text-slate-400 dark:text-emerald-200/50" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" strokeLinecap="round" />
      </svg>
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        aria-label={placeholder}
        className="h-11 w-full rounded-2xl border border-[#0f2d1e]/[0.06] bg-white pl-10 pr-3 text-[15px] text-[#0d2118] shadow-[0_4px_16px_rgba(15,45,30,0.04)] outline-none transition placeholder:text-slate-400 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20 dark:border-emerald-400/[0.10] dark:bg-[#121f1a]/95 dark:text-white dark:placeholder:text-emerald-200/40 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button type="button" aria-label="Очистить поиск" onClick={() => onChange("")} className="absolute right-2 top-1/2 flex size-7 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-emerald-900/40">
          ✕
        </button>
      )}
    </label>
  );
}

const TOOL =
  "relative flex size-11 shrink-0 items-center justify-center rounded-2xl border shadow-[0_4px_16px_rgba(15,45,30,0.04)] transition ";
const TOOL_OFF = "border-[#0f2d1e]/[0.06] bg-white text-[#355245] hover:bg-[#f4fbf7] dark:border-emerald-400/[0.10] dark:bg-[#121f1a]/95 dark:text-emerald-100 dark:hover:bg-emerald-950/60";
const TOOL_ON = "border-transparent bg-brand-700 text-white";

export function FilterButton({ active, onClick, label = "Фильтр", children }: { active: boolean; onClick: () => void; label?: string; children?: ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} aria-pressed={active} onClick={onClick} className={TOOL + (active ? TOOL_ON : TOOL_OFF)}>
      {children ?? (
        <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
      )}
      {active && <span className="absolute right-1.5 top-1.5 size-2 rounded-full bg-amber-400" />}
    </button>
  );
}

export function SortButton<T extends string>({ value, options, onChange }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const changed = value !== options[0]?.value;
  return (
    <label title="Сортировка" className={TOOL + " cursor-pointer " + (changed ? TOOL_ON : TOOL_OFF)}>
      <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M8 4v16M8 20l-3-3M8 20l3-3M16 20V4M16 4l-3 3M16 4l3 3" />
      </svg>
      <select aria-label="Сортировка" value={value} onChange={(e) => onChange(e.target.value as T)} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PillRow({ children }: { children: ReactNode }) {
  return <div className="no-print -mx-1 flex items-center gap-2 overflow-x-auto whitespace-nowrap px-1 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">{children}</div>;
}

export function Pill({ active, onClick, children, count }: { active: boolean; onClick: () => void; children: ReactNode; count?: number }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={
        "h-9 shrink-0 whitespace-nowrap rounded-full px-4 text-sm font-medium transition " +
        (active
          ? "bg-brand-700 text-white shadow-sm"
          : "bg-white text-slate-600 shadow-[0_2px_8px_rgba(15,45,30,0.04)] hover:bg-[#f4fbf7] dark:bg-[#121f1a]/95 dark:text-slate-300 dark:hover:bg-emerald-950/60")
      }
    >
      {children}
      {count !== undefined && <span className={"ml-1 text-xs " + (active ? "opacity-80" : "opacity-60")}>{count}</span>}
    </button>
  );
}

export function PillSelect<T extends string>({ value, options, onChange, icon }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; icon?: ReactNode }) {
  const label = options.find((o) => o.value === value)?.label ?? "";
  return (
    <label className="relative flex h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-[#e6f3ec] px-3.5 text-sm font-medium text-[#355245] dark:bg-emerald-950/70 dark:text-emerald-100">
      {icon}
      {label}
      <span aria-hidden className="text-xs opacity-60">▾</span>
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value as T)} className="absolute inset-0 cursor-pointer opacity-0">
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Avatar({ name, tone = "default" }: { name: string; tone?: "default" | "red" }) {
  const letter = (name.trim().slice(0, 1) || "?").toUpperCase();
  return (
    <span
      aria-hidden
      className={
        "flex size-10 shrink-0 items-center justify-center rounded-full text-sm font-semibold " +
        (tone === "red" ? "bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-300" : "bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300")
      }
    >
      {letter}
    </span>
  );
}

export function ListCard({ children }: { children: ReactNode }) {
  return <section className="card overflow-hidden !p-0">{children}</section>;
}

export function ListEmpty({ children }: { children: ReactNode }) {
  return <div className="muted px-4 py-10 text-center text-sm">{children}</div>;
}

export function ListFooter({ left, right }: { left: ReactNode; right?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#0f2d1e]/[0.06] bg-[#f4fbf7] px-4 py-3 text-sm dark:border-emerald-400/15 dark:bg-emerald-950/35">
      <span className="muted">{left}</span>
      {right && <span className="font-semibold tabular-nums">{right}</span>}
    </div>
  );
}

export function RowMenuButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="mr-1 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full text-slate-400 touch-manipulation transition hover:bg-[#e6f3ec] hover:text-[#148f47] active:bg-[#d7efe2] dark:text-emerald-200/50 dark:hover:bg-emerald-950/70"
    >
      <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
        <circle cx="12" cy="5" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="12" cy="19" r="1.8" />
      </svg>
    </button>
  );
}

/**
 * Строка-ссылка списка: мгновенный визуальный отклик и переход с первого касания.
 * Использует стандартный <Link> + useTransition (без хрупкого перехвата pointerup),
 * чтобы строка сразу подсвечивалась во время загрузки карточки и не требовала повторных нажатий.
 */
const ROW_TOUCH =
  " relative select-none touch-manipulation cursor-pointer [-webkit-touch-callout:none] active:bg-[#eef7f1] dark:active:bg-emerald-950/40";

export function ListRowLink({ href, className = "", children, onClick, ...rest }: ComponentProps<typeof Link> & { href: string }) {
  const router = useRouter();
  const appNav = useAppNavigate();
  const [pending, startTransition] = useTransition();
  return (
    <Link
      href={href}
      prefetch={true}
      draggable={false}
      aria-busy={pending || undefined}
      className={className + ROW_TOUCH + (pending ? " bg-[#eef7f1] opacity-75 dark:bg-emerald-950/40" : "")}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented) return;
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        if (appNav && isInterceptableHref(href)) {
          appNav(href);
          return;
        }
        if (pending) return;
        startTransition(() => {
          router.push(href);
        });
      }}
      {...rest}
    >
      {children}
      {pending && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 animate-pulse bg-gradient-to-r from-[#21a038] via-[#19b965] to-[#12b5a6]"
        />
      )}
    </Link>
  );
}

/** Строка-кнопка (открывает форму/окно): чистый click + touch-manipulation. */
export function ListRowButton({ className = "", children, onClick, ...rest }: ComponentProps<"button">) {
  return (
    <button type="button" className={className + ROW_TOUCH} onClick={onClick} {...rest}>
      {children}
    </button>
  );
}

export type SheetItem = {
  label: string;
  href?: string;
  external?: boolean;
  onClick?: () => void;
  icon?: ReactNode;
  danger?: boolean;
  hint?: string;
};

/**
 * Компактное контекстное меню строки ⋮ (в стиле системы: лёгкое всплывающее меню рядом с кнопкой).
 * Не перекрывает весь экран, не блокирует прокрутку, автоматически подстраивается под края экрана
 * и срабатывает с первого нажатия.
 */
export function RowMenu({
  label,
  title,
  subtitle,
  note,
  items,
}: {
  label: string;
  title?: string;
  subtitle?: string;
  note?: string;
  items: SheetItem[];
}) {
  const router = useRouter();
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const appNav = useAppNavigate();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);

  const computePos = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const mobile = vw < 768;
    const topSafe = mobile ? 68 : 12;
    const bottomSafe = mobile ? 92 : 12;
    const width = Math.min(268, vw - 24);
    const right = Math.max(12, Math.min(vw - width - 12, vw - rect.right));
    const spaceBelow = vh - bottomSafe - rect.bottom - 6;
    const spaceAbove = rect.top - topSafe - 6;
    const measured = menuRef.current?.offsetHeight ?? 0;
    const estHeight = measured || Math.min(360, items.length * 44 + (title ? 46 : 8) + (note ? 36 : 0));
    const openUp = spaceBelow < estHeight && spaceAbove > spaceBelow;
    const maxHeight = Math.max(160, Math.min(380, openUp ? spaceAbove : spaceBelow));
    if (openUp) {
      setPos({ position: "fixed", right, bottom: Math.max(bottomSafe, vh - rect.top + 6), width, maxHeight });
    } else {
      setPos({ position: "fixed", right, top: Math.max(topSafe, rect.bottom + 6), width, maxHeight });
    }
  };

  useLayoutEffect(() => {
    if (!open) return;
    computePos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, items.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current && e.target instanceof Node && menuRef.current.contains(e.target)) return;
      setOpen(false);
    };
    const onResize = () => setOpen(false);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    window.addEventListener("resize", onResize, { passive: true });
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", onScroll, { capture: true });
      window.removeEventListener("resize", onResize);
    };
  }, [open]);

  const toggle = () => {
    if (open) {
      setOpen(false);
    } else {
      computePos();
      setOpen(true);
    }
  };

  const itemCls = (danger?: boolean) =>
    "flex w-full cursor-pointer items-center gap-2.5 px-3 py-2.5 text-left text-[14px] font-medium touch-manipulation transition hover:bg-[#f1faf5] active:bg-[#e3f5eb] dark:hover:bg-emerald-950/60 dark:active:bg-emerald-950 " +
    (danger ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-emerald-50");

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
        className={
          "mr-1 flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full touch-manipulation transition " +
          (open
            ? "bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/80 dark:text-emerald-300"
            : "text-slate-400 hover:bg-[#e6f3ec] hover:text-[#148f47] active:bg-[#d7efe2] dark:text-emerald-200/50 dark:hover:bg-emerald-950/70")
        }
      >
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>

      {open && typeof document !== "undefined" && pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[119]" onClick={() => setOpen(false)} aria-hidden />
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              style={pos}
              className="z-[120] overflow-y-auto overscroll-contain rounded-2xl border border-[#0f2d1e]/[0.09] bg-white/95 py-1 shadow-[0_14px_38px_rgba(13,33,24,0.16)] backdrop-blur-xl animate-pop dark:border-emerald-400/15 dark:bg-[#10221a]/95 dark:shadow-[0_16px_40px_rgba(0,0,0,0.45)]"
            >
              {(title || subtitle) && (
                <div className="border-b border-[#0f2d1e]/[0.06] px-3 py-2 dark:border-emerald-400/10">
                  {title && <div className="truncate text-xs font-semibold text-[#0d2118] dark:text-white">{title}</div>}
                  {subtitle && <div className="muted truncate text-[11px]">{subtitle}</div>}
                </div>
              )}
              {note && <p className="muted border-b border-[#0f2d1e]/[0.06] px-3 py-2 text-xs dark:border-emerald-400/10">{note}</p>}
              <div className="divide-y divide-[#0f2d1e]/[0.04] dark:divide-emerald-400/[0.06]">
                {items.map((item) => {
                  const inner = (
                    <>
                      {item.icon && (
                        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-sm dark:bg-emerald-900/45" aria-hidden>
                          {item.icon}
                        </span>
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate leading-snug">{item.label}</span>
                        {item.hint && <span className="muted block truncate text-[11px] font-normal">{item.hint}</span>}
                      </span>
                    </>
                  );
                  if (item.href && item.external) {
                    return (
                      <a
                        key={item.label}
                        role="menuitem"
                        href={item.href}
                        target={item.href.startsWith("http") ? "_blank" : undefined}
                        rel="noreferrer"
                        className={itemCls(item.danger)}
                        onClick={() => setTimeout(() => setOpen(false), 60)}
                      >
                        {inner}
                      </a>
                    );
                  }
                  if (item.href) {
                    const href = item.href;
                    return (
                      <a
                        key={item.label}
                        role="menuitem"
                        href={href}
                        className={itemCls(item.danger)}
                        onClick={(e) => {
                          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                            setOpen(false);
                            return;
                          }
                          e.preventDefault();
                          setOpen(false);
                          if (appNav && isInterceptableHref(href)) {
                            appNav(href);
                          } else {
                            router.push(href);
                          }
                        }}
                      >
                        {inner}
                      </a>
                    );
                  }
                  return (
                    <button
                      key={item.label}
                      role="menuitem"
                      type="button"
                      className={itemCls(item.danger)}
                      onClick={() => {
                        setOpen(false);
                        item.onClick?.();
                      }}
                    >
                      {inner}
                    </button>
                  );
                })}
              </div>
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

/** Модальная шторка для форм (редактирование, запись контакта, пополнение и т.п.). */
export function ActionSheet({ open, title, subtitle, onClose, children }: { open: boolean; title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);
  if (!open || !mounted || typeof document === "undefined") return null;
  // Портал в body: <main> имеет анимацию page-enter (transform), из-за чего fixed-элементы
  // внутри него позиционировались относительно main, а не экрана.
  return createPortal(
    <div className="fixed inset-0 z-[120] flex items-end justify-center bg-black/45 backdrop-blur-[2px] animate-fade sm:items-center sm:p-4" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="sheet-up flex max-h-[82dvh] w-full flex-col overflow-hidden rounded-t-3xl border-t border-emerald-900/10 bg-white shadow-2xl dark:border-emerald-400/15 dark:bg-[#0f241b] sm:max-w-md sm:rounded-3xl sm:border"
      >
        <div className="mx-auto mb-1 mt-2.5 h-1 w-10 shrink-0 rounded-full bg-slate-300 dark:bg-emerald-800" />
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-4 pb-3 pt-2 dark:border-emerald-900/40">
          <div className="min-w-0">
            <div className="truncate font-semibold text-[#0d2118] dark:text-white">{title}</div>
            {subtitle && <div className="muted truncate text-xs">{subtitle}</div>}
          </div>
          <button type="button" aria-label="Закрыть" onClick={onClose} className="flex size-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-emerald-950 dark:text-emerald-200">
            ✕
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
        <div className="shrink-0 px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <button type="button" onClick={onClose} className="w-full rounded-2xl bg-slate-100 py-3 text-[15px] font-medium text-[#0d2118] hover:bg-slate-200 dark:bg-emerald-950 dark:text-white">
            Отмена
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function SheetLink({ item, onDone }: { item: SheetItem; onDone: () => void }) {
  const router = useRouter();
  const cls =
    "flex w-full cursor-pointer items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-left text-[15px] touch-manipulation transition hover:bg-[#f4fbf7] dark:border-emerald-400/10 dark:hover:bg-emerald-950/40 " +
    (item.danger ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-white");
  const inner = (
    <>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-base dark:bg-emerald-900/40" aria-hidden>
        {item.icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{item.label}</span>
        {item.hint && <span className="muted block truncate text-xs">{item.hint}</span>}
      </span>
      <span className="text-slate-300 dark:text-emerald-200/30" aria-hidden>
        ›
      </span>
    </>
  );
  if (item.href && item.external) {
    return (
      <a href={item.href} target={item.href.startsWith("http") ? "_blank" : undefined} rel="noreferrer" className={cls} onClick={() => setTimeout(onDone, 60)}>
        {inner}
      </a>
    );
  }
  if (item.href) {
    const href = item.href;
    return (
      <a
        href={href}
        className={cls}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
            onDone();
            return;
          }
          e.preventDefault();
          onDone();
          router.push(href);
        }}
      >
        {inner}
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      onClick={() => {
        onDone();
        item.onClick?.();
      }}
    >
      {inner}
    </button>
  );
}

export function useToast() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 1800);
    return () => clearTimeout(t);
  }, [msg]);
  const node = msg ? (
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-[90] flex justify-center px-4 sm:bottom-8">
      <div className="rounded-full bg-[#0d2118] px-4 py-2 text-sm text-white shadow-lg dark:bg-emerald-100 dark:text-[#0d2118]">{msg}</div>
    </div>
  ) : null;
  return { toast: setMsg, node };
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function downloadCsv(filename: string, lines: string[]) {
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function csvCell(v: string | number) {
  const s = String(v ?? "");
  return /[;"]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** Поиск без учёта регистра; телефоны сравниваются по цифрам. */
export function matchQuery(q: string, fields: (string | null | undefined)[]) {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const digits = s.replace(/\D/g, "");
  return fields.some((f) => {
    if (!f) return false;
    const v = f.toLowerCase();
    if (v.includes(s)) return true;
    if (digits.length >= 3 && /^[\d\s+\-()]+$/.test(s)) {
      const fd = v.replace(/\D/g, "");
      const d8 = digits.startsWith("8") ? "7" + digits.slice(1) : digits;
      return fd.includes(digits) || fd.includes(d8);
    }
    return false;
  });
}

export function dealsWord(n: number) {
  const n10 = n % 10;
  const n100 = n % 100;
  if (n10 === 1 && n100 !== 11) return "договор";
  if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return "договора";
  return "договоров";
}

export function rub(kopecks: number) {
  const k = Math.round(kopecks || 0);
  const sign = k < 0 ? "−" : "";
  const abs = Math.abs(k);
  const r = Math.floor(abs / 100);
  const kop = abs % 100;
  return sign + r.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") + (kop ? "," + kop.toString().padStart(2, "0") : "") + "\u00a0₽";
}
