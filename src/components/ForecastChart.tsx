"use client";
import { useState } from "react";
import { formatRub } from "@/lib/money";

export interface ForecastPoint {
  key: string;
  label: string;
  expected: number;
}

export function ForecastChart({ items }: { items: ForecastPoint[] }) {
  const total = items.reduce((s, x) => s + x.expected, 0);
  const max = Math.max(1, ...items.map((x) => x.expected));
  const [selectedIdx, setSelectedIdx] = useState<number>(0);
  const active = items[selectedIdx] ?? items[0];

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <div className="muted text-xs">Ожидается за 6 месяцев</div>
          <div className="text-xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
            {formatRub(total)}
          </div>
        </div>
        {active && (
          <div className="rounded-xl bg-[#ecfdf3] px-3 py-1.5 text-right text-xs dark:bg-emerald-950/60">
            <div className="font-semibold text-[#148f47] dark:text-emerald-300">{active.label}</div>
            <div className="font-bold text-[#0d2118] dark:text-white">
              {formatRub(active.expected)}
              {total > 0 ? (
                <span className="muted ml-1 font-normal">
                  ({Math.round((active.expected * 100) / total)}%)
                </span>
              ) : null}
            </div>
          </div>
        )}
      </div>

      <div className="flex h-36 items-end gap-2 pt-4">
        {items.map((item, idx) => {
          const pct = Math.max(6, Math.round((Math.max(0, item.expected) / max) * 100));
          const isSelected = idx === selectedIdx;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => setSelectedIdx(idx)}
              onMouseEnter={() => setSelectedIdx(idx)}
              className="group relative flex h-full flex-1 flex-col items-center justify-end focus:outline-none"
              aria-label={item.label + ": " + formatRub(item.expected)}
            >
              <div className="pointer-events-none mb-1 hidden text-[10px] font-semibold text-[#148f47] sm:block dark:text-emerald-300">
                {item.expected > 0 ? Math.round(item.expected / 100).toLocaleString("ru-RU") : "0"}
              </div>
              <div
                className={
                  "w-full max-w-10 origin-bottom rounded-t-xl transition-all duration-200 " +
                  (isSelected ? "ring-2 ring-[#19b965]/50 brightness-105" : "opacity-80 group-hover:opacity-100")
                }
                style={{
                  height: pct + "%",
                  background: isSelected
                    ? "linear-gradient(180deg, #21a038 0%, #12b5a6 100%)"
                    : "linear-gradient(180deg, #34d399 0%, #14b8a6 100%)",
                }}
              />
              <span
                className={
                  "mt-1.5 truncate text-[10px] font-medium " +
                  (isSelected ? "font-bold text-[#0d2118] dark:text-white" : "text-[#5a7568] dark:text-emerald-200/55")
                }
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      <p className="muted mt-3 text-xs">
        По неоплаченным платежам графика активных договоров; просроченное прошлых месяцев учтено в текущем месяце. Нажмите на столбец для деталей.
      </p>
    </div>
  );
}
