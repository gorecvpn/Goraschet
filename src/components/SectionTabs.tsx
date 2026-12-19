"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";

export type SectionTabItem = {
  id: string;
  label: string;
  badge?: number | string;
  content: ReactNode;
};

export function SectionTabs({
  tabs,
  defaultTab,
  initialTab,
  hashAliases,
  extraAction,
  ariaLabel = "Разделы",
}: {
  tabs: SectionTabItem[];
  defaultTab?: string;
  initialTab?: string;
  hashAliases?: Record<string, string>;
  extraAction?: ReactNode;
  ariaLabel?: string;
}) {
  const validIds = useMemo(() => new Set(tabs.map((t) => t.id)), [tabs]);
  const resolveId = (raw?: string | null): string | null => {
    if (!raw) return null;
    const clean = raw.replace(/^#/, "").trim();
    if (validIds.has(clean)) return clean;
    if (hashAliases && hashAliases[clean] && validIds.has(hashAliases[clean])) {
      return hashAliases[clean];
    }
    return null;
  };

  const fallback = resolveId(initialTab) ?? resolveId(defaultTab) ?? tabs[0]?.id ?? "";
  const [active, setActive] = useState<string>(fallback);

  useEffect(() => {
    const syncFromHash = () => {
      const target = resolveId(window.location.hash);
      if (target) setActive(target);
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [validIds]);

  const selectTab = (id: string) => {
    setActive(id);
    if (typeof window !== "undefined") {
      try {
        window.history.replaceState(null, "", "#" + id);
      } catch {
        // ignore history errors
      }
    }
  };

  const current = tabs.find((t) => t.id === active) ?? tabs[0];

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label={ariaLabel}
        className="no-print flex flex-nowrap items-center gap-1.5 overflow-x-auto whitespace-nowrap rounded-2xl border border-[#0f2d1e]/[0.08] bg-white/80 p-1.5 shadow-sm backdrop-blur [scrollbar-width:none] [&::-webkit-scrollbar]:hidden dark:border-emerald-400/10 dark:bg-[#0d1d16]/85"
      >
        {tabs.map((t) => {
          const isActive = t.id === current?.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => selectTab(t.id)}
              className={
                "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-xs font-semibold transition sm:text-sm " +
                (isActive
                  ? "bg-[#148f47] text-white shadow-sm dark:bg-emerald-600"
                  : "text-[#2c473a] hover:bg-emerald-500/[0.08] dark:text-emerald-100/80 dark:hover:bg-emerald-400/10")
              }
            >
              <span>{t.label}</span>
              {t.badge !== undefined && t.badge !== 0 && t.badge !== "" && (
                <span
                  className={
                    "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums " +
                    (isActive
                      ? "bg-white/20 text-white"
                      : "bg-emerald-500/15 text-[#116b35] dark:bg-emerald-400/15 dark:text-emerald-300")
                  }
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
        {extraAction && <div className="ml-auto shrink-0">{extraAction}</div>}
      </div>

      <div role="tabpanel">{current?.content}</div>
    </div>
  );
}
