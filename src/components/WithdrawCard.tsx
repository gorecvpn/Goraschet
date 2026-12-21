import { AppLink } from "@/components/AppNavigationContext";
import { Money } from "@/components/ui";
import type { WithdrawBreakdown } from "@/lib/stats";

export function WithdrawCard({
  breakdown,
  href,
  className = "",
}: {
  breakdown: WithdrawBreakdown;
  href?: string;
  className?: string;
}) {
  const { cashboxesTotal, supplierDebt, investorPayoutsDue, freeCash, availableToWithdraw, shortfallReason } = breakdown;
  return (
    <div
      className={
        "card relative overflow-hidden border-emerald-200/80 bg-gradient-to-br from-[#f2fcf6] via-white to-[#eefaf7] dark:border-emerald-400/20 dark:from-[#12261e] dark:via-[#121f1a] dark:to-[#10221f] " +
        className
      }
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2 w-2 rounded-full bg-[#19b965]" />
            <span className="text-xs font-bold uppercase tracking-wider text-[#148f47] dark:text-emerald-300">
              Свободный капитал
            </span>
          </div>
          <div className="mt-1.5 text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
            <Money v={availableToWithdraw} />
          </div>
          <p className="muted mt-1 text-xs">{breakdown.summaryLine}</p>
        </div>
        {href && (
          <AppLink href={href} className="btn-sec btn-sm rounded-full">
            Подробнее →
          </AppLink>
        )}
      </div>

      <div className="mt-4 grid gap-2 rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/75 p-3 text-xs sm:grid-cols-3 dark:border-emerald-400/12 dark:bg-[#0d1914]/60">
        <div className="flex items-center justify-between sm:block">
          <div className="muted">В кассах</div>
          <div className="mt-0.5 font-bold text-[#0d2118] dark:text-white">
            <Money v={cashboxesTotal} />
          </div>
        </div>
        <div className="flex items-center justify-between sm:block">
          <div className="muted">Долг поставщикам</div>
          <div className={"mt-0.5 font-bold " + (supplierDebt > 0 ? "text-amber-700 dark:text-amber-400" : "text-[#0d2118] dark:text-white")}>
            {supplierDebt > 0 ? "−" : ""}<Money v={supplierDebt} />
          </div>
        </div>
        <div className="flex items-center justify-between sm:block">
          <div className="muted">Инвесторам</div>
          <div className={"mt-0.5 font-bold " + (investorPayoutsDue > 0 ? "text-sky-700 dark:text-sky-400" : "text-[#0d2118] dark:text-white")}>
            {investorPayoutsDue > 0 ? "−" : ""}<Money v={investorPayoutsDue} />
          </div>
        </div>
      </div>

      {shortfallReason ? (
        <div className="mt-3 rounded-xl border border-amber-200/80 bg-amber-50/80 px-3 py-2 text-xs text-amber-800 dark:border-amber-500/20 dark:bg-amber-950/35 dark:text-amber-300">
          {shortfallReason}
          {freeCash < 0 ? (
            <> (разница: <Money v={freeCash} className="font-semibold" />)</>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
