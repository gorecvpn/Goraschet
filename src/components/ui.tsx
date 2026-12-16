import Link from "next/link";
import type { ReactNode } from "react";
import { formatRub } from "@/lib/money";

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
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
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="font-semibold tracking-tight">{title}</h2>}
          {actions && <div className="no-print flex flex-wrap gap-2">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

const TONE = {
  default: "text-slate-900 dark:text-white",
  good: "text-emerald-600 dark:text-emerald-400",
  bad: "text-rose-600 dark:text-rose-400",
  warn: "text-amber-600 dark:text-amber-400",
};

export function Stat({ label, value, hint, tone = "default", href }: { label: string; value: ReactNode; hint?: ReactNode; tone?: keyof typeof TONE; href?: string }) {
  const inner = (
    <div className={"card h-full " + (href ? "card-hover" : "")}>
      <div className="muted text-xs font-medium">{label}</div>
      <div className={"mt-1 text-lg font-semibold tracking-tight tabular-nums sm:text-2xl " + TONE[tone]}>{value}</div>
      {hint && <div className="muted mt-1 text-xs">{hint}</div>}
    </div>
  );
  return href ? <Link href={href} className="block">{inner}</Link> : inner;
}

export function Money({ v, className = "" }: { v: number | null | undefined; className?: string }) {
  return <span className={"whitespace-nowrap tabular-nums " + className}>{formatRub(v ?? 0)}</span>;
}

const BADGE = {
  slate: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
  green: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  red: "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
  amber: "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  blue: "bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300",
};

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: keyof typeof BADGE }) {
  return <span className={"inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium " + BADGE[tone]}>{children}</span>;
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
  return <div className="-mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5"><table className="tbl">{children}</table></div>;
}

export function Progress({ value, max, tone = "brand" }: { value: number; max: number; tone?: "brand" | "red" }) {
  const pct = max > 0 ? Math.min(100, Math.round((value * 100) / max)) : 0;
  return (
    <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
      <div className={"h-full rounded-full transition-[width] duration-700 " + (tone === "red" ? "bg-rose-500" : "bg-brand-500")} style={{ width: pct + "%" }} />
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={"skeleton " + className} />;
}
