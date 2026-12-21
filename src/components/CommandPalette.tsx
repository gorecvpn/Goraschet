"use client";
import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useRouter } from "next/navigation";
import type { Role } from "@prisma/client";
import type { NavItem } from "./Nav";
import { NavIcon } from "@/components/NavIcon";
import { isInterceptableHref, useAppNavigate } from "@/components/AppNavigationContext";

export interface SearchHit {
  id: string;
  title: string;
  subtitle?: string;
  href: string;
  kind: "action" | "page" | "client" | "contract" | "investor";
  icon?: string;
}

function quickActionsFor(role: Role): SearchHit[] {
  const out: SearchHit[] = [];
  if (role === "OWNER" || role === "MANAGER") {
    out.push({ id: "act-contract", title: "+ Новый договор", subtitle: "Оформить рассрочку Мурабаха", href: "/contracts/new", kind: "action", icon: "▤" });
    out.push({ id: "act-client", title: "+ Новый клиент", subtitle: "Добавить карточку клиента", href: "/clients/new", kind: "action", icon: "☺" });
  }
  if (role !== "COLLECTOR") {
    out.push({ id: "act-payment", title: "+ Принять оплату", subtitle: "Внести платёж по договору", href: "/payments/new", kind: "action", icon: "₽" });
    out.push({ id: "act-calc", title: "Калькулятор рассрочки", subtitle: "Быстрый расчёт графика", href: "/calculator", kind: "action", icon: "∑" });
  }
  return out;
}

const KIND_LABEL: Record<SearchHit["kind"], string> = {
  action: "Действия",
  page: "Разделы",
  client: "Клиенты",
  contract: "Договоры",
  investor: "Инвесторы",
};

export function CommandPalette({ role, navItems, offlineSearch }: { role: Role; navItems: NavItem[]; offlineSearch?: (query: string) => SearchHit[] }) {
  const router = useRouter();
  const appNav = useAppNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [remote, setRemote] = useState<SearchHit[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const openPalette = useCallback(() => {
    setOpen(true);
    setActiveIdx(0);
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      } else if (e.key === "Escape" && open) {
        e.preventDefault();
        setOpen(false);
      }
    };
    const onCustomOpen = () => openPalette();
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("goraschet-open-search", onCustomOpen);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("goraschet-open-search", onCustomOpen);
    };
  }, [open, openPalette]);

  useEffect(() => {
    if (open) {
      const t = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(t);
    } else {
      setQuery("");
      setRemote([]);
      setActiveIdx(0);
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 1) {
      setRemote([]);
      setLoading(false);
      return;
    }
    if (offlineSearch) {
      setRemote(offlineSearch(q));
      setActiveIdx(0);
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/search?q=" + encodeURIComponent(q), { signal: ctrl.signal });
        if (!res.ok) return;
        const data = (await res.json()) as { clients?: SearchHit[]; contracts?: SearchHit[]; investors?: SearchHit[] };
        setRemote([...(data.clients ?? []), ...(data.contracts ?? []), ...(data.investors ?? [])]);
        setActiveIdx(0);
      } catch {
        // abort or network error
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, open, offlineSearch]);

  const localItems = useMemo(() => {
    const actions = quickActionsFor(role);
    const pages: SearchHit[] = navItems
      .filter((n) => !n.external)
      .map((n) => ({ id: "nav-" + n.href, title: n.label, subtitle: n.group, href: n.href, kind: "page", icon: n.icon }));
    const q = query.trim().toLowerCase();
    if (!q) return [...actions, ...pages.slice(0, 6)];
    return [...actions, ...pages].filter(
      (it) => it.title.toLowerCase().includes(q) || (it.subtitle ?? "").toLowerCase().includes(q)
    );
  }, [role, navItems, query]);

  const allItems = useMemo(() => [...remote, ...localItems], [remote, localItems]);

  const go = useCallback(
    (item: SearchHit) => {
      setOpen(false);
      if (appNav && isInterceptableHref(item.href)) {
        appNav(item.href);
      } else {
        router.push(item.href);
      }
    },
    [router, appNav]
  );

  const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => (allItems.length ? (i + 1) % allItems.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => (allItems.length ? (i - 1 + allItems.length) % allItems.length : 0));
    } else if (e.key === "Enter" && allItems[activeIdx]) {
      e.preventDefault();
      go(allItems[activeIdx]);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-[#06160f]/45 px-3 pt-[10vh] backdrop-blur-[2px] dark:bg-black/65"
      onClick={(e) => {
        if (e.target === e.currentTarget) setOpen(false);
      }}
    >
      <div className="w-full max-w-xl overflow-hidden rounded-[24px] border border-[#0f2d1e]/[0.1] bg-white shadow-2xl dark:border-emerald-400/20 dark:bg-[#121f1a]">
        <div className="flex items-center gap-2.5 border-b border-[#0f2d1e]/[0.08] px-4 py-3 dark:border-emerald-400/12">
          <span className="text-base text-[#148f47] dark:text-emerald-300" aria-hidden>⌕</span>
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onInputKeyDown}
            placeholder="Поиск клиентов, договоров, разделов и действий…"
            className="w-full bg-transparent text-sm text-[#0d2118] placeholder-[#6b8577] focus:outline-none dark:text-white dark:placeholder-emerald-200/45"
          />
          {loading && <span className="muted text-xs">…</span>}
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-lg border border-[#0f2d1e]/[0.1] px-2 py-0.5 text-[11px] font-medium text-[#5a7568] hover:bg-slate-100 dark:border-emerald-400/15 dark:text-emerald-200/70 dark:hover:bg-emerald-950/50"
          >
            Esc
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2">
          {allItems.length === 0 ? (
            <div className="muted px-3 py-6 text-center text-sm">Ничего не найдено</div>
          ) : (
            <ul className="space-y-0.5">
              {allItems.map((it, idx) => {
                const active = idx === activeIdx;
                return (
                  <li key={it.kind + "-" + it.id}>
                    <button
                      type="button"
                      onClick={() => go(it)}
                      onMouseEnter={() => setActiveIdx(idx)}
                      className={
                        "flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm transition " +
                        (active
                          ? "bg-[#ecfdf3] text-[#0d2118] dark:bg-emerald-900/45 dark:text-white"
                          : "text-[#0d2118] hover:bg-[#f5fbf7] dark:text-emerald-50 dark:hover:bg-emerald-950/40")
                      }
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/10 text-xs text-[#148f47] dark:bg-emerald-400/15 dark:text-emerald-300">
                          <NavIcon icon={it.icon ?? (it.kind === "client" ? "☺" : it.kind === "contract" ? "▤" : "◇")} className="h-[18px] w-[18px]" />
                        </span>
                        <div className="min-w-0">
                          <div className="truncate font-semibold">{it.title}</div>
                          {it.subtitle && <div className="muted truncate text-xs">{it.subtitle}</div>}
                        </div>
                      </div>
                      <span className="shrink-0 rounded-full bg-[#0f2d1e]/[0.05] px-2 py-0.5 text-[10px] font-semibold text-[#5a7568] dark:bg-emerald-400/10 dark:text-emerald-200/70">
                        {KIND_LABEL[it.kind]}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[#0f2d1e]/[0.06] px-4 py-2 text-[11px] text-[#6b8577] dark:border-emerald-400/10 dark:text-emerald-200/45">
          <span>↑↓ выбор · Enter открыть · Esc закрыть</span>
          <span>Ctrl+K / ⌘K</span>
        </div>
      </div>
    </div>
  );
}

export function SearchTriggerButton({ compact = false }: { compact?: boolean }) {
  const open = () => window.dispatchEvent(new Event("goraschet-open-search"));
  if (compact) {
    return (
      <button
        type="button"
        onClick={open}
        aria-label="Быстрый поиск"
        className="btn-sec btn-sm rounded-full px-3 text-xs"
      >
        ⌕ Поиск
      </button>
    );
  }
  return (
    <button
      type="button"
      onClick={open}
      className="mx-3 mb-2 flex items-center justify-between gap-2 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4fbf7] px-3.5 py-2 text-xs font-medium text-[#4a6658] transition hover:border-emerald-300 hover:bg-[#ecfdf3] dark:border-emerald-400/15 dark:bg-emerald-950/35 dark:text-emerald-200/75 dark:hover:bg-emerald-950/60"
    >
      <span className="flex items-center gap-2 truncate">
        <span aria-hidden>⌕</span>
        <span>Поиск…</span>
      </span>
      <kbd className="rounded-md border border-[#0f2d1e]/[0.1] bg-white px-1.5 py-0.5 text-[10px] font-semibold text-[#5a7568] dark:border-emerald-400/15 dark:bg-[#0d1914] dark:text-emerald-200/60">
        ⌘K
      </kbd>
    </button>
  );
}
