import { formatRub } from "@/lib/money";

/** Столбчатая диаграмма на CSS с плавным появлением. */
export function BarChart({ data, series }: { data: { label: string; values: number[] }[]; series: { name: string; color: string }[] }) {
  const max = Math.max(1, ...data.flatMap((d) => d.values));
  return (
    <div>
      {/* На узком экране 12 месяцев с подписями не помещаются: диаграмма прокручивается
          внутри карточки, а не растягивает страницу шире экрана. */}
      <div className="-mx-4 -mt-8 overflow-x-auto px-4 pt-8 sm:-mx-5 sm:px-5">
      <div className="flex h-44 items-end gap-1.5 sm:gap-2">
        {data.map((d, i) => (
          <div key={i} className="group relative flex h-full min-w-9 flex-1 flex-col justify-end">
            <div className="flex h-full items-end justify-center gap-0.5">
              {d.values.map((v, j) => (
                <div
                  key={j}
                  className="w-full max-w-5 origin-bottom rounded-t-md transition-opacity group-hover:opacity-80"
                  style={{ height: Math.max(2, (Math.max(0, v) / max) * 100) + "%", background: series[j].color, animation: "grow .6s cubic-bezier(.22,1,.36,1) both", animationDelay: i * 30 + "ms" }}
                />
              ))}
            </div>
            <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-1 hidden -translate-x-1/2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-[11px] text-white shadow-lg group-hover:block dark:bg-slate-700">
              {d.label}: {d.values.map((v, j) => series[j].name + " " + formatRub(v)).join(" · ")}
            </div>
            <div className="mt-1 truncate text-center text-[10px] text-slate-400">{d.label}</div>
          </div>
        ))}
      </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-3 text-xs">
        {series.map((s) => (
          <span key={s.name} className="muted flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm" style={{ background: s.color }} />{s.name}</span>
        ))}
      </div>
      <style>{"@keyframes grow{from{transform:scaleY(0)}to{transform:scaleY(1)}}"}</style>
    </div>
  );
}
