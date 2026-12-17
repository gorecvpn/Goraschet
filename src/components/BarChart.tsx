"use client";
import { formatRub } from "@/lib/money";

export type BarSeries = { name: string; color: string };
export type BarPoint = { label: string; values: number[] };

export function BarChart({ data, series }: { data: BarPoint[]; series: BarSeries[] }) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  return (
    <div>
      {/* На узком экране 12 месяцев с подписями не помещаются: диаграмма прокручивается
          внутри карточки, а не растягивает страницу шире экрана. */}
      <div className="-mx-4 -mt-8 overflow-x-auto px-4 pt-8 sm:-mx-6 sm:px-6">
        <div className="flex h-48 items-end gap-2 sm:gap-2.5">
          {data.map((d, i) => (
            <div key={i} className="group relative flex h-full min-w-9 flex-1 flex-col justify-end">
              <div className="flex h-full items-end justify-center gap-1">
                {d.values.map((v, j) => (
                  <div
                    key={j}
                    className="w-full max-w-5 origin-bottom rounded-t-xl transition-all duration-200 group-hover:brightness-110"
                    style={{
                      height: Math.max(3, (Math.max(0, v) / max) * 100) + "%",
                      background: j === 0
                        ? "linear-gradient(180deg, #19b965 0%, #12b5a6 100%)"
                        : series[j].color,
                      animation: "sber-bar-grow .65s cubic-bezier(.22,1,.36,1) both",
                      animationDelay: i * 32 + "ms",
                    }}
                  />
                ))}
              </div>
              <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-xl bg-[#0d241b] px-3 py-1.5 text-[11px] font-medium text-white shadow-xl group-hover:block dark:bg-emerald-950">
                {d.label}: {d.values.map((v, j) => series[j].name + " " + formatRub(v)).join(" · ")}
              </div>
              <div className="mt-1.5 truncate text-center text-[10px] font-medium text-[#5a7568] dark:text-emerald-200/55">{d.label}</div>
            </div>
          ))}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-3 text-xs">
        {series.map((s, j) => (
          <span key={s.name} className="muted flex items-center gap-1.5 font-medium">
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ background: j === 0 ? "linear-gradient(135deg, #21a038, #12b5a6)" : s.color }}
            />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}
