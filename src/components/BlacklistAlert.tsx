import type { BlacklistHit } from "@/lib/blacklist";
import { formatRub } from "@/lib/money";
import { formatDate } from "@/lib/dates";

export function BlacklistAlert({ hits }: { hits: BlacklistHit[] }) {
  if (!hits.length) return null;
  const others = hits.filter((h) => !h.own).length;
  return (
    <div className="page-enter mb-4 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200">
      <div className="font-semibold">⚠ Клиент в чёрном списке{others ? " — отмечен другими компаниями: " + others : ""}</div>
      <ul className="mt-2 space-y-1">
        {hits.map((h) => (
          <li key={h.id}>
            {h.own ? "Ваша запись" : "Другая компания"} · {formatDate(h.createdAt)} · совпадение: {h.matchedBy.join(", ") || "—"} · {h.reason}
            {h.amountDue ? " · долг " + formatRub(h.amountDue) : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}
