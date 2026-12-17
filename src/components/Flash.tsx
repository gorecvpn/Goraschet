export function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <div
      role="status"
      className={
        "no-print page-enter mb-4 flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-sm font-medium shadow-sm " +
        (err
          ? "border-rose-200/80 bg-rose-50/95 text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
          : "border-emerald-200/80 bg-[#e9fbf1] text-[#0f6d34] dark:border-emerald-800/80 dark:bg-emerald-950/60 dark:text-emerald-200")
      }
    >
      <span className={"flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs text-white " + (err ? "bg-rose-600" : "bg-emerald-600")}>
        {err ? "!" : "✓"}
      </span>
      <span>{err ?? ok}</span>
    </div>
  );
}
