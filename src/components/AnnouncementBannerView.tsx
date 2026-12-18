import type { ReactNode } from "react";
import type { AnnouncementLevel } from "@/lib/announcementsPure";

export const BANNER_STYLE: Record<AnnouncementLevel, { box: string; icon: string; button: string }> = {
  INFO: {
    box: "border-sky-200 bg-sky-50 text-sky-950 dark:border-sky-400/25 dark:bg-sky-950/40 dark:text-sky-50",
    icon: "bg-sky-500 text-white",
    button: "bg-sky-600 text-white hover:bg-sky-700",
  },
  SUCCESS: {
    box: "border-emerald-200 bg-emerald-50 text-emerald-950 dark:border-emerald-400/25 dark:bg-emerald-950/40 dark:text-emerald-50",
    icon: "bg-emerald-500 text-white",
    button: "bg-emerald-600 text-white hover:bg-emerald-700",
  },
  WARNING: {
    box: "border-amber-200 bg-amber-50 text-amber-950 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-50",
    icon: "bg-amber-500 text-white",
    button: "bg-amber-600 text-white hover:bg-amber-700",
  },
  DANGER: {
    box: "border-rose-200 bg-rose-50 text-rose-950 dark:border-rose-400/25 dark:bg-rose-950/40 dark:text-rose-50",
    icon: "bg-rose-600 text-white",
    button: "bg-rose-600 text-white hover:bg-rose-700",
  },
};

export const BANNER_ICON: Record<AnnouncementLevel, string> = {
  INFO: "ℹ",
  SUCCESS: "✓",
  WARNING: "⚠",
  DANGER: "⛔",
};

/** Вид одного баннера (используется и в кабинетах, и в предпросмотре админки). */
export function AnnouncementBannerView({
  level,
  title,
  body,
  action,
  onClose,
}: {
  level: AnnouncementLevel;
  title: string;
  body: string;
  action?: ReactNode;
  onClose?: () => void;
}) {
  const s = BANNER_STYLE[level] ?? BANNER_STYLE.INFO;
  return (
    <div
      role={level === "DANGER" || level === "WARNING" ? "alert" : "status"}
      className={"flex items-start gap-3 rounded-2xl border px-4 py-3 shadow-sm " + s.box}
    >
      <span
        className={"mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold " + s.icon}
        aria-hidden
      >
        {BANNER_ICON[level] ?? BANNER_ICON.INFO}
      </span>
      <div className="min-w-0 flex-1">
        {title && <div className="text-sm font-bold leading-snug">{title}</div>}
        {body && <div className="mt-0.5 whitespace-pre-line text-sm leading-snug opacity-90">{body}</div>}
        {action && <div className="mt-2">{action}</div>}
      </div>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Закрыть уведомление"
          className="-mr-1 -mt-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-lg leading-none opacity-60 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        >
          ×
        </button>
      )}
    </div>
  );
}
