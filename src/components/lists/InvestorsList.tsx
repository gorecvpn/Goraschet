"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ActionSheet, Avatar, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SheetLink, SortButton, copyText, matchQuery, rub, useToast, type SheetItem,
} from "./ListKit";
import { SubmitButton } from "@/components/SubmitButton";

export type InvestorRow = {
  id: string;
  name: string;
  phone: string;
  phoneFmt: string;
  profitShareLabel: string;
  capitalShareLabel: string;
  publicToken: string;
  autoReinvestProfit: boolean;
  paused: boolean;
  archived: boolean;
  balance: number;
  inDeals: number;
  free: number;
  accrued: number;
  payable: number;
};

type Tab = "active" | "payout" | "paused" | "archive";
type Sort = "balance" | "free" | "payable" | "name";

export function InvestorsList({
  rows: all,
  boxes,
  today,
  initialTab = "active",
  payoutInvestor,
}: {
  rows: InvestorRow[];
  boxes: { id: string; name: string }[];
  today: string;
  initialTab?: string;
  payoutInvestor: (investorId: string, fd: FormData) => Promise<void>;
}) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>(
    initialTab === "payout" || initialTab === "paused" || initialTab === "archive" ? initialTab : "active",
  );
  const [sort, setSort] = useState<Sort>("balance");
  const [menu, setMenu] = useState<InvestorRow | null>(null);
  const [payoutFor, setPayoutFor] = useState<InvestorRow | null>(null);
  const { toast, node: toastNode } = useToast();

  const inTab = (r: InvestorRow, t: Tab) =>
    t === "archive"
      ? r.archived
      : t === "paused"
        ? !r.archived && r.paused
        : t === "payout"
          ? !r.archived && r.payable > 0
          : !r.archived && !r.paused;

  const counts = useMemo(
    () => ({
      active: all.filter((r) => inTab(r, "active")).length,
      payout: all.filter((r) => inTab(r, "payout")).length,
      paused: all.filter((r) => inTab(r, "paused")).length,
      archive: all.filter((r) => inTab(r, "archive")).length,
    }),
    [all],
  );

  const rows = useMemo(() => {
    const f = all.filter((r) => inTab(r, tab) && matchQuery(q, [r.name, r.phone, r.phoneFmt]));
    return f.sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name, "ru");
      if (sort === "free") return b.free - a.free || b.balance - a.balance;
      if (sort === "payable") return b.payable - a.payable || b.balance - a.balance;
      return b.balance - a.balance || a.name.localeCompare(b.name, "ru");
    });
  }, [all, tab, q, sort]);

  const totalBalance = useMemo(() => rows.reduce((s, r) => s + r.balance, 0), [rows]);
  const totalFree = useMemo(() => rows.reduce((s, r) => s + Math.max(0, r.free), 0), [rows]);

  const waDigits = (p: string) => {
    const d = p.replace(/D/g, "");
    return d.length === 11 && d.startsWith("8") ? "7" + d.slice(1) : d;
  };

  const menuItems = (r: InvestorRow): SheetItem[] => {
    const items: SheetItem[] = [
      { label: "Открыть карточку", href: "/investors/" + r.id, icon: "👤" },
    ];
    if (r.payable > 0 && boxes.length > 0) {
      items.push({
        label: "Записать выплату",
        hint: "К выплате " + rub(r.payable),
        icon: "💸",
        onClick: () => {
          setMenu(null);
          setPayoutFor(r);
        },
      });
    }
    if (r.publicToken) {
      items.push(
        { label: "Открыть кабинет инвестора", href: "/i/" + r.publicToken, external: true, icon: "🔗" },
        {
          label: "Скопировать ссылку кабинета",
          icon: "📋",
          onClick: async () => {
            const url = window.location.origin + "/i/" + r.publicToken;
            const ok = await copyText(url);
            setMenu(null);
            toast(ok ? "Ссылка на кабинет скопирована" : "Не удалось скопировать");
          },
        },
      );
    }
    if (r.phone) {
      const digits = waDigits(r.phone);
      items.push(
        { label: "Позвонить", hint: r.phoneFmt, href: "tel:+" + digits, external: true, icon: "📞" },
        { label: "Написать в WhatsApp", href: "https://wa.me/" + digits, external: true, icon: "💬" },
      );
    }
    return items;
  };

  return (
    <div className="space-y-3">
      <div className="no-print flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Имя или телефон инвестора" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "balance", label: "По балансу" },
            { value: "free", label: "По свободному капиталу" },
            { value: "payable", label: "К выплате" },
            { value: "name", label: "По имени" },
          ]}
        />
      </div>

      <PillRow>
        <Pill active={tab === "active"} onClick={() => setTab("active")} count={counts.active}>Работают</Pill>
        <Pill active={tab === "payout"} onClick={() => setTab("payout")} count={counts.payout}>К выплате</Pill>
        <Pill active={tab === "paused"} onClick={() => setTab("paused")} count={counts.paused}>На паузе</Pill>
        <Pill active={tab === "archive"} onClick={() => setTab("archive")} count={counts.archive}>Архив</Pill>
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>{tab === "payout" ? "Выплачивать некому" : "Инвесторов не найдено"}</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => (
              <div key={r.id} className="flex items-center">
                <Link
                  href={"/investors/" + r.id}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                >
                  <Avatar name={r.name} tone={r.paused || r.archived ? "red" : "default"} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-[15px] font-medium text-[#0d2118] dark:text-white">{r.name}</span>
                      {r.paused && !r.archived && (
                        <span className="shrink-0 rounded-full bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
                          пауза
                        </span>
                      )}
                      {r.archived && (
                        <span className="shrink-0 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                          архив
                        </span>
                      )}
                    </div>
                    <div className="muted truncate text-xs">
                      {[
                        r.phoneFmt || null,
                        "доля " + r.profitShareLabel,
                        "в работе " + rub(r.inDeals),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-[15px] font-semibold text-[#0d2118] dark:text-white">{rub(r.balance)}</div>
                    {r.payable > 0 ? (
                      <div className="text-xs font-medium text-amber-600 dark:text-amber-400">к выплате {rub(r.payable)}</div>
                    ) : (
                      <div className="muted text-xs">свободно {rub(Math.max(0, r.free))}</div>
                    )}
                  </div>
                </Link>
                <RowMenuButton label={"Действия: " + r.name} onClick={() => setMenu(r)} />
              </div>
            ))}
          </div>
        )}
        <ListFooter
          left={"Показано: " + rows.length + " · свободно " + rub(totalFree)}
          right={"Баланс: " + rub(totalBalance)}
        />
      </ListCard>

      <ActionSheet
        open={Boolean(menu)}
        title={menu?.name ?? ""}
        subtitle={menu ? "Баланс " + rub(menu.balance) + " · доля " + menu.profitShareLabel : undefined}
        onClose={() => setMenu(null)}
      >
        {menu && menuItems(menu).map((item) => <SheetLink key={item.label} item={item} onDone={() => setMenu(null)} />)}
      </ActionSheet>

      <ActionSheet
        open={Boolean(payoutFor)}
        title={payoutFor ? "Выплата: " + payoutFor.name : ""}
        subtitle={payoutFor ? "К выплате " + rub(payoutFor.payable) : undefined}
        onClose={() => setPayoutFor(null)}
      >
        {payoutFor && (
          <form
            action={payoutInvestor.bind(null, payoutFor.id)}
            onSubmit={() => setPayoutFor(null)}
            className="space-y-3 border-t border-[#0f2d1e]/[0.06] px-4 pt-3 pb-2 dark:border-emerald-400/10"
          >
            <input name="amount" inputMode="decimal" required defaultValue={String(payoutFor.payable / 100)} placeholder="Сумма, ₽" className="input" />
            <select name="cashboxId" className="input">
              {boxes.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
            <input name="date" type="date" required defaultValue={today} className="input" />
            <SubmitButton className="btn w-full">Записать выплату</SubmitButton>
          </form>
        )}
      </ActionSheet>

      {toastNode}
    </div>
  );
}
