"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, SearchBox, matchQuery, rub } from "./ListKit";
import { ReminderActions } from "@/components/ReminderActions";
import type { ReminderKindCode } from "@/lib/paymentReminders";

export type ReminderRow = {
  scheduleItemId: string;
  contractId: string;
  clientId: string;
  clientName: string;
  clientPhone: string;
  clientPhoneFmt: string;
  contractNumber: string;
  product: string;
  dueDateLabel: string;
  daysLabel: string;
  amountLeft: number;
  kind: ReminderKindCode;
  kindLabel: string;
  messageText: string;
  waUrl: string;
  tgUrl: string;
  canSendBot: boolean;
  needsTgChatId: boolean;
};

type Tab = "all" | "GENTLE_OVERDUE" | "DUE_TODAY" | "UPCOMING";

const KIND_BADGE: Record<ReminderKindCode, string> = {
  GENTLE_OVERDUE: "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
  DUE_TODAY: "bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300",
  UPCOMING: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
};

export function RemindersList({ rows: all }: { rows: ReminderRow[] }) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");

  const counts = useMemo(
    () => ({
      all: all.length,
      GENTLE_OVERDUE: all.filter((r) => r.kind === "GENTLE_OVERDUE").length,
      DUE_TODAY: all.filter((r) => r.kind === "DUE_TODAY").length,
      UPCOMING: all.filter((r) => r.kind === "UPCOMING").length,
    }),
    [all],
  );

  const rows = useMemo(
    () =>
      all.filter((r) => {
        if (tab !== "all" && r.kind !== tab) return false;
        return matchQuery(q, [r.clientName, r.clientPhone, r.clientPhoneFmt, r.contractNumber, r.product]);
      }),
    [all, tab, q],
  );

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Клиент, телефон, договор или товар" />
      </div>

      <PillRow>
        <Pill active={tab === "all"} onClick={() => setTab("all")} count={counts.all}>Все</Pill>
        <Pill active={tab === "GENTLE_OVERDUE"} onClick={() => setTab("GENTLE_OVERDUE")} count={counts.GENTLE_OVERDUE}>Просрочка</Pill>
        <Pill active={tab === "DUE_TODAY"} onClick={() => setTab("DUE_TODAY")} count={counts.DUE_TODAY}>Сегодня</Pill>
        <Pill active={tab === "UPCOMING"} onClick={() => setTab("UPCOMING")} count={counts.UPCOMING}>Ближайшие 7 дн.</Pill>
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>Напоминаний по выбранному фильтру нет</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((item) => (
              <div key={item.scheduleItemId} className="px-4 py-3.5">
                <div className="flex items-center gap-3">
                  <Avatar name={item.clientName} tone={item.kind === "GENTLE_OVERDUE" ? "red" : "default"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <Link href={"/clients/" + item.clientId} className="truncate text-[15px] font-medium text-[#0d2118] hover:underline dark:text-white">
                        {item.clientName}
                      </Link>
                      <span className={"shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold " + KIND_BADGE[item.kind]}>
                        {item.kindLabel}
                      </span>
                    </div>
                    <div className="muted truncate text-xs">
                      <Link href={"/contracts/" + item.contractId} className="hover:underline">
                        {item.contractNumber} · {item.product}
                      </Link>
                      {" · "}
                      {item.dueDateLabel} ({item.daysLabel})
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[15px] font-semibold text-[#0d2118] dark:text-white">{rub(item.amountLeft)}</div>
                    <div className="muted text-xs">{item.clientPhoneFmt}</div>
                  </div>
                </div>

                <p className="mt-2.5 rounded-xl bg-[#f4fbf7] p-2.5 text-xs leading-relaxed text-[#2c473a] dark:bg-emerald-950/35 dark:text-emerald-100/80">
                  {item.messageText}
                </p>

                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
                  <ReminderActions
                    contractId={item.contractId}
                    paymentId={item.scheduleItemId}
                    clientId={item.clientId}
                    kind={item.kind}
                    messageText={item.messageText}
                    waUrl={item.waUrl}
                    tgUrl={item.tgUrl}
                    canSendBot={item.canSendBot}
                  />
                  {item.needsTgChatId && (
                    <Link href={"/clients/" + item.clientId} className="muted text-xs hover:underline">
                      Укажите Telegram Chat ID клиента для бота
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        <ListFooter
          left={"Напоминаний: " + rows.length}
          right={rub(rows.reduce((s, r) => s + r.amountLeft, 0))}
        />
      </ListCard>
    </div>
  );
}
