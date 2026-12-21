"use client";
import { useState, useMemo } from "react";
import { AppLink } from "@/components/AppNavigationContext";
import { formatRub } from "@/lib/money";

export interface CalendarScheduleItem {
  id: string;
  dueDate: string; // YYYY-MM-DD
  amount: number;
  paidAmount: number;
  contractId: string;
  contractNumber: string;
  clientId: string;
  clientName: string;
  productName: string;
}

const WEEKDAYS = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const MONTHS_FULL = [
  "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
  "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
];

function pad2(n: number) {
  return n < 10 ? "0" + n : String(n);
}

export function PaymentsCalendar({
  year,
  month, // 1..12
  todayIso,
  items,
  canPay,
}: {
  year: number;
  month: number;
  todayIso: string;
  items: CalendarScheduleItem[];
  canPay: boolean;
}) {
  const monthPrefix = year + "-" + pad2(month);
  const defaultSelected = todayIso.startsWith(monthPrefix) ? todayIso : null;
  const [selectedDay, setSelectedDay] = useState<string | null>(defaultSelected);

  const byDay = useMemo(() => {
    const map = new Map<string, CalendarScheduleItem[]>();
    for (const it of items) {
      const list = map.get(it.dueDate);
      if (list) list.push(it);
      else map.set(it.dueDate, [it]);
    }
    return map;
  }, [items]);

  const prevMonth = month === 1 ? (year - 1) + "-12" : year + "-" + pad2(month - 1);
  const nextMonth = month === 12 ? (year + 1) + "-01" : year + "-" + pad2(month + 1);
  const todayMonth = todayIso.slice(0, 7);

  const firstWeekday = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7; // 0=Mon..6=Sun
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();

  const cells: (string | null)[] = [];
  for (let i = 0; i < firstWeekday; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(monthPrefix + "-" + pad2(d));
  while (cells.length % 7 !== 0) cells.push(null);

  const monthDue = items.reduce((s, it) => s + it.amount, 0);
  const monthPaid = items.reduce((s, it) => s + it.paidAmount, 0);
  const monthRemaining = items.reduce((s, it) => s + Math.max(0, it.amount - it.paidAmount), 0);

  const selectedItems = selectedDay ? byDay.get(selectedDay) ?? [] : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <AppLink href={"/payments?view=calendar&month=" + prevMonth} className="btn-sec btn-sm rounded-xl">
            ←
          </AppLink>
          <h2 className="min-w-36 text-center text-base font-bold text-[#0d2118] dark:text-white">
            {MONTHS_FULL[month - 1]} {year}
          </h2>
          <AppLink href={"/payments?view=calendar&month=" + nextMonth} className="btn-sec btn-sm rounded-xl">
            →
          </AppLink>
          <AppLink href={"/payments?view=calendar&month=" + todayMonth} className="btn-sec btn-sm rounded-xl">
            Сегодня
          </AppLink>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" /> Оплачено
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Ожидается / частично
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Просрочено
          </span>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7fbf8] p-3 text-xs dark:border-emerald-400/12 dark:bg-emerald-950/30">
        <div>
          <div className="muted">По графику за месяц</div>
          <div className="mt-0.5 text-sm font-bold text-[#0d2118] dark:text-white">{formatRub(monthDue)}</div>
        </div>
        <div>
          <div className="muted">Оплачено</div>
          <div className="mt-0.5 text-sm font-bold text-[#148f47] dark:text-emerald-300">{formatRub(monthPaid)}</div>
        </div>
        <div>
          <div className="muted">Осталось</div>
          <div className="mt-0.5 text-sm font-bold text-amber-700 dark:text-amber-300">{formatRub(monthRemaining)}</div>
        </div>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
        {WEEKDAYS.map((w) => (
          <div key={w} className="py-1 text-center text-[11px] font-semibold text-[#5a7568] dark:text-emerald-200/55">
            {w}
          </div>
        ))}
        {cells.map((iso, idx) => {
          if (!iso) return <div key={"e-" + idx} className="h-16 rounded-xl sm:h-20" />;
          const dayItems = byDay.get(iso) ?? [];
          const dayNum = parseInt(iso.slice(8, 10), 10);
          const totalSum = dayItems.reduce((s, it) => s + it.amount, 0);
          const allPaid = dayItems.length > 0 && dayItems.every((it) => it.paidAmount >= it.amount);
          const hasOverdue = dayItems.some((it) => it.paidAmount < it.amount && iso < todayIso);
          const isToday = iso === todayIso;
          const isSelected = iso === selectedDay;

          let toneClass =
            "border-[#0f2d1e]/[0.07] bg-white hover:border-emerald-300 dark:border-emerald-400/10 dark:bg-[#121f1a]";
          if (dayItems.length > 0) {
            if (hasOverdue) {
              toneClass =
                "border-rose-200 bg-rose-50/80 hover:border-rose-400 dark:border-rose-500/30 dark:bg-rose-950/35";
            } else if (allPaid) {
              toneClass =
                "border-emerald-200 bg-emerald-50/80 hover:border-emerald-400 dark:border-emerald-500/30 dark:bg-emerald-950/35";
            } else {
              toneClass =
                "border-amber-200 bg-amber-50/80 hover:border-amber-400 dark:border-amber-500/30 dark:bg-amber-950/35";
            }
          }

          return (
            <button
              key={iso}
              type="button"
              onClick={() => setSelectedDay(iso === selectedDay ? null : iso)}
              className={
                "flex h-16 flex-col justify-between rounded-xl border p-1.5 text-left transition sm:h-20 sm:p-2 " +
                toneClass +
                (isSelected ? " ring-2 ring-[#19b965] ring-offset-1 dark:ring-offset-[#0b1410]" : "") +
                (isToday && !isSelected ? " ring-1 ring-[#148f47]/60" : "")
              }
            >
              <div className="flex items-center justify-between gap-1">
                <span
                  className={
                    "text-xs font-bold " +
                    (isToday
                      ? "rounded-full bg-[#19b965] px-1.5 py-0.5 text-[10px] text-white"
                      : "text-[#0d2118] dark:text-white")
                  }
                >
                  {dayNum}
                </span>
                {dayItems.length > 0 && (
                  <span
                    className={
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold " +
                      (hasOverdue
                        ? "bg-rose-600 text-white"
                        : allPaid
                          ? "bg-emerald-600 text-white"
                          : "bg-amber-500 text-white")
                    }
                  >
                    {dayItems.length}
                  </span>
                )}
              </div>
              {dayItems.length > 0 ? (
                <div className="truncate text-[10px] font-semibold text-[#0d2118] sm:text-[11px] dark:text-emerald-100">
                  {Math.round(totalSum / 100).toLocaleString("ru-RU")} ₽
                </div>
              ) : (
                <span className="text-[10px] opacity-0">0</span>
              )}
            </button>
          );
        })}
      </div>

      {selectedDay && (
        <div className="rounded-2xl border border-[#0f2d1e]/[0.08] bg-white p-4 dark:border-emerald-400/15 dark:bg-[#121f1a]">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="font-bold text-[#0d2118] dark:text-white">
              Платежи на {selectedDay.split("-").reverse().join(".")}
              <span className="muted ml-2 text-xs font-normal">({selectedItems.length})</span>
            </h3>
            <button type="button" onClick={() => setSelectedDay(null)} className="muted text-xs hover:underline">
              Свернуть
            </button>
          </div>
          {selectedItems.length === 0 ? (
            <p className="muted text-sm">На этот день платежей по графику нет.</p>
          ) : (
            <ul className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {selectedItems.map((it) => {
                const rem = Math.max(0, it.amount - it.paidAmount);
                const paid = rem === 0;
                const overdue = !paid && it.dueDate < todayIso;
                return (
                  <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <AppLink href={"/clients/" + it.clientId} className="font-semibold hover:text-[#148f47]">
                        {it.clientName}
                      </AppLink>
                      <div className="muted text-xs">
                        <AppLink href={"/contracts/" + it.contractId} className="link">
                          {it.contractNumber}
                        </AppLink>{" "}
                        · {it.productName}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="text-right">
                        <div className="font-bold">{formatRub(it.amount)}</div>
                        {paid ? (
                          <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">Оплачен</span>
                        ) : overdue ? (
                          <span className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                            Просрочен · остаток {formatRub(rem)}
                          </span>
                        ) : (
                          <span className="text-xs font-semibold text-amber-700 dark:text-amber-400">
                            Осталось {formatRub(rem)}
                          </span>
                        )}
                      </div>
                      {!paid && canPay && (
                        <AppLink href={"/payments/new?contractId=" + it.contractId} className="btn btn-sm rounded-xl">
                          Принять
                        </AppLink>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
