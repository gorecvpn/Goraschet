import { AppLink } from "@/components/AppNavigationContext";
import type { ReactNode } from "react";
import { formatRub } from "@/lib/money";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-3xl">{title}</h1>
        {subtitle && <div className="muted mt-1 text-sm">{subtitle}</div>}
      </div>
      {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ title, children, actions, className = "" }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={"card " + className}>
      {(title || actions) && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-base font-bold tracking-tight text-[#0f241b] dark:text-white">{title}</h2>}
          {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

const TONE = {
  default: "text-[#0f241b] dark:text-white",
  good: "text-[#148f47] dark:text-emerald-400",
  bad: "text-rose-600 dark:text-rose-400",
  warn: "text-amber-600 dark:text-amber-400",
};

export function Stat({
  label,
  value,
  hint,
  tone = "default",
  href,
  accent,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof TONE;
  href?: string;
  accent?: "mint" | "sky" | "lavender" | "peach";
}) {
  const bg = accent ? " sber-pastel-" + accent : "";
  const inner = (
    <div className={"card group h-full" + bg + (href ? " card-hover" : "")}>
      <div className="flex items-start justify-between gap-2">
        <div className="muted text-xs font-medium">{label}</div>
        {href && (
          <span className="text-xs font-semibold text-emerald-600/70 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-emerald-600 dark:text-emerald-400/70" aria-hidden>
            →
          </span>
        )}
      </div>
      <div className={"mt-1.5 text-lg font-bold tracking-tight tabular-nums sm:text-2xl " + TONE[tone]}>{value}</div>
      {hint && <div className="muted mt-1.5 text-xs leading-snug">{hint}</div>}
    </div>
  );
  return href ? <AppLink href={href} className="block">{inner}</AppLink> : inner;
}

export function Money({ v, className = "" }: { v: number | null | undefined; className?: string }) {
  return <span className={"whitespace-nowrap tabular-nums " + className}>{formatRub(v ?? 0)}</span>;
}

const BADGE = {
  slate: "bg-[#edf4f0] text-[#355245] dark:bg-emerald-950/70 dark:text-emerald-200/80",
  green: "bg-[#dcfce7] text-[#116b35] dark:bg-emerald-900/50 dark:text-emerald-300",
  red: "bg-rose-100 text-rose-800 dark:bg-rose-900/45 dark:text-rose-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-900/45 dark:text-amber-300",
  blue: "bg-sky-100 text-sky-800 dark:bg-sky-900/45 dark:text-sky-300",
};

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: keyof typeof BADGE }) {
  return <span className={"inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold " + BADGE[tone]}>{children}</span>;
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={"block " + className}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="muted py-10 text-center text-sm">{children}</div>;
}

export function Table({ children }: { children: ReactNode }) {
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:px-6">
      <table className="tbl">{children}</table>
    </div>
  );
}

export function Progress({ value, max, tone = "brand" }: { value: number; max: number; tone?: "brand" | "red" }) {
  const pct = max > 0 ? Math.min(100, Math.round((value * 100) / max)) : 0;
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
      <div
        className={"h-full rounded-full transition-[width] duration-700 ease-out " + (tone === "red" ? "bg-rose-500" : "")}
        style={{
          width: pct + "%",
          ...(tone === "brand" ? { background: "linear-gradient(90deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" } : {}),
        }}
      />
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={"skeleton " + className} />;
}
