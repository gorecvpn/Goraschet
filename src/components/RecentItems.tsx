"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { NavIcon } from "@/components/NavIcon";

const STORAGE_KEY = "goraschet_recent_v1";
const UPDATE_EVENT = "goraschet-recent-updated";
const MAX_ITEMS = 6;

export interface RecentItem {
  href: string;
  title: string;
  subtitle?: string;
  kind: "client" | "contract" | "investor";
  visitedAt: number;
}

function readRecent(): RecentItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, MAX_ITEMS) : [];
  } catch {
    return [];
  }
}

export function RecordRecent({
  href,
  title,
  subtitle,
  kind,
}: {
  href: string;
  title: string;
  subtitle?: string;
  kind: RecentItem["kind"];
}) {
  useEffect(() => {
    try {
      const prev = readRecent().filter((x) => x.href !== href);
      const next: RecentItem[] = [{ href, title, subtitle, kind, visitedAt: Date.now() }, ...prev].slice(0, MAX_ITEMS);
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      window.dispatchEvent(new Event(UPDATE_EVENT));
    } catch {
      // ignore storage quota / privacy mode errors
    }
  }, [href, title, subtitle, kind]);
  return null;
}

const KIND_ICON: Record<RecentItem["kind"], string> = {
  client: "☺",
  contract: "▤",
  investor: "◇",
};

export function RecentItemsList() {
  const [items, setItems] = useState<RecentItem[]>([]);

  useEffect(() => {
    const sync = () => setItems(readRecent());
    sync();
    window.addEventListener(UPDATE_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(UPDATE_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  if (items.length === 0) return null;

  const clear = () => {
    try {
      window.localStorage.removeItem(STORAGE_KEY);
      setItems([]);
      window.dispatchEvent(new Event(UPDATE_EVENT));
    } catch {
      // ignore
    }
  };

  return (
    <div className="mb-3 px-1">
      <div className="flex items-center justify-between px-2.5 pb-1.5">
        <span className="text-[10px] font-bold uppercase tracking-widest text-[#6b8577] dark:text-emerald-200/45">
          Недавно открытые
        </span>
        <button
          type="button"
          onClick={clear}
          className="text-[10px] font-medium text-[#6b8577] transition hover:text-[#148f47] dark:text-emerald-200/50 dark:hover:text-emerald-300"
        >
          Очистить
        </button>
      </div>
      <div className="flex flex-col gap-0.5">
        {items.map((it) => (
          <Link
            key={it.href}
            href={it.href}
            className="flex items-center gap-2 rounded-xl px-2.5 py-1.5 text-xs text-[#223c30] transition hover:bg-[#ecfdf3] dark:text-emerald-100/85 dark:hover:bg-emerald-950/50"
          >
            <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-emerald-500/10 text-[11px] text-[#148f47] dark:bg-emerald-400/15 dark:text-emerald-300">
              <NavIcon icon={KIND_ICON[it.kind]} className="h-[16px] w-[16px]" />
            </span>
            <span className="min-w-0 truncate font-medium">{it.title}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
