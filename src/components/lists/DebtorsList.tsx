"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { SubmitButton } from "@/components/SubmitButton";
import { ListRowLink,
  ActionSheet, Avatar, FilterButton, ListCard, ListEmpty, ListFooter, Pill, PillRow, RowMenuButton, SearchBox,
  SortButton, matchQuery, rub,
} from "./ListKit";

export type DebtorRow = {
  id: string;
  clientId: string;
  name: string;
  phone: string;
  phoneFmt: string;
  number: string;
  product: string;
  overdueAmount: number;
  dueTodayAmount: number;
  overdueDays: number;
  risk: number;
  lastContact: string | null;
  lastContactText: string | null;
  promise: string | null; // formatted date
  promiseAmount: string | null;
  broken: boolean;
  reason: string | null;
  manager: string | null;
  inCall: boolean;
  inNoContact: boolean;
  inPromises: boolean;
  inBroken: boolean;
  inToday: boolean;
  inOverdue: boolean;
};

type Tab = "all" | "call" | "nocontact" | "promises" | "broken" | "today";
type Sort = "risk" | "sum" | "days" | "name";

export function DebtorsList({
  rows: all, initialTab = "all", initialMin = 0, canPay, todayIso, backBase, addContact, remindNow,
}: {
  rows: DebtorRow[];
  initialTab?: string;
  initialMin?: number;
  canPay: boolean;
  todayIso: string;
  backBase: string;
  addContact: (contractId: string, fd: FormData) => Promise<void>;
  remindNow: (contractId: string) => Promise<void>;
}) {
  const tabsAll: Tab[] = ["all", "call", "nocontact", "promises", "broken", "today"];
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>(tabsAll.includes(initialTab as Tab) ? (initialTab as Tab) : "all");
  const [sort, setSort] = useState<Sort>("risk");
  const [showMin, setShowMin] = useState(initialMin > 0);
  const [minDays, setMinDays] = useState(initialMin);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [contactId, setContactId] = useState<string | null>(null);

  const searched = useMemo(
    () => all.filter((r) => matchQuery(q, [r.name, r.phone, r.phoneFmt, r.number, r.product]) && (minDays <= 0 || r.overdueDays >= minDays || (tab === "today" && r.inToday))),
    [all, q, minDays, tab],
  );
  const inTab = (r: DebtorRow, t: Tab) =>
    t === "call" ? r.inCall : t === "nocontact" ? r.inNoContact : t === "promises" ? r.inPromises : t === "broken" ? r.inBroken : t === "today" ? r.inToday : r.inOverdue;
  const counts = Object.fromEntries(tabsAll.map((t) => [t, searched.filter((r) => inTab(r, t)).length])) as Record<Tab, number>;
  const rows = useMemo(() => {
    return searched
      .filter((r) => inTab(r, tab))
      .sort((a, b) => {
        if (sort === "sum") return amount(b) - amount(a);
        if (sort === "days") return b.overdueDays - a.overdueDays;
        if (sort === "name") return a.name.localeCompare(b.name, "ru");
        return b.risk - a.risk;
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searched, tab, sort]);
  function amount(r: DebtorRow) {
    return tab === "today" ? r.dueTodayAmount + r.overdueAmount : r.overdueAmount;
  }
  const sum = rows.reduce((s, r) => s + amount(r), 0);
  const menu = all.find((r) => r.id === menuId) ?? null;
  const contact = all.find((r) => r.id === contactId) ?? null;

  const tabs: [Tab, string][] = [
    ["all", "Все"],
    ["call", "Связаться сегодня"],
    ["nocontact", "Без контакта"],
    ["promises", "Обещали"],
    ["broken", "Нарушили"],
    ["today", "Платят сегодня"],
  ];

  const iconBtn = "flex size-9 items-center justify-center rounded-full bg-[#e6f3ec] text-base text-[#148f47] transition hover:bg-[#d5ecdf] dark:bg-emerald-950/70 dark:text-emerald-300";

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <SearchBox value={q} onChange={setQ} placeholder="Клиент, телефон, № договора" />
        <FilterButton active={minDays > 0 || showMin} onClick={() => setShowMin((v) => !v)} label="Просрочка от N дней" />
        <SortButton
          value={sort}
          onChange={setSort}
          options={[
            { value: "risk", label: "По риску" },
            { value: "sum", label: "По сумме" },
            { value: "days", label: "По дням просрочки" },
            { value: "name", label: "По клиенту" },
          ]}
        />
      </div>
      {showMin && (
        <div className="card flex flex-wrap items-center gap-2 !p-3 text-sm">
          <span className="muted">Просрочка от</span>
          <input type="number" min={0} value={minDays || ""} onChange={(e) => setMinDays(Math.max(0, parseInt(e.target.value, 10) || 0))} className="input w-24" aria-label="Дней просрочки" />
          <span className="muted">дней</span>
          {minDays > 0 && (
            <button type="button" className="btn-sec btn-sm" onClick={() => setMinDays(0)}>
              Сбросить
            </button>
          )}
        </div>
      )}
      <PillRow>
        {tabs.map(([k, l]) => (
          <Pill key={k} active={tab === k} onClick={() => setTab(k)} count={counts[k]}>
            {l}
          </Pill>
        ))}
      </PillRow>

      <ListCard>
        {rows.length === 0 ? (
          <ListEmpty>{tab === "all" ? "Просрочек нет — все платят по графику" : "В этой вкладке записей нет"}</ListEmpty>
        ) : (
          <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
            {rows.map((r) => (
              <div key={r.id} className="py-3 pl-4 pr-1">
                <div className="flex items-center">
                  <ListRowLink href={"/contracts/" + r.id} className="flex min-w-0 flex-1 items-center gap-3">
                    <Avatar name={r.name} tone={r.overdueAmount > 0 ? "red" : "default"} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{r.name}</span>
                      <span className="muted mt-0.5 block truncate text-sm">
                        <span className="font-medium text-[#148f47] dark:text-emerald-400">{r.number}</span>
                        {r.overdueDays > 0 ? " · просрочка " + r.overdueDays + " дн." : " · платёж сегодня"}
                        {r.promise ? (r.broken ? " · нарушил " : " · обещал ") + r.promise : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-[15px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">{rub(amount(r))}</span>
                      <span className="muted block text-xs">{tab === "today" ? "к оплате" : "просрочено"}</span>
                    </span>
                  </ListRowLink>
                  <RowMenuButton label={"Действия: " + r.name} onClick={() => setMenuId(r.id)} />
                </div>
                <div className="mt-2 flex items-center gap-2 pl-[52px]">
                  <a href={"tel:+" + r.phone} className={iconBtn} aria-label={"Позвонить " + r.name} title="Позвонить">✆</a>
                  <form action={remindNow.bind(null, r.id)} className="inline">
                    <SubmitButton className={iconBtn + " !text-xs font-bold"}>WA</SubmitButton>
                  </form>
                  <button type="button" className="h-9 rounded-full bg-[#e6f3ec] px-3.5 text-sm font-medium text-[#148f47] transition hover:bg-[#d5ecdf] dark:bg-emerald-950/70 dark:text-emerald-300" onClick={() => setContactId(r.id)}>
                    Контакт
                  </button>
                  {canPay && (
                    <Link href={"/payments/new?contractId=" + r.id} className="btn btn-sm !h-9 !rounded-full">
                      Оплата
                    </Link>
                  )}
                  {r.reason && <span className="ml-auto hidden truncate text-xs text-amber-700 dark:text-amber-400 sm:inline">{r.reason}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
        <ListFooter left={<>Всего: {rows.length}</>} right={<span className="text-rose-600 dark:text-rose-400">{rub(sum)}</span>} />
      </ListCard>

      <ActionSheet
        open={!!menu}
        title={menu?.name ?? ""}
        subtitle={menu ? menu.number + " · " + menu.phoneFmt + (menu.lastContact ? " · контакт " + menu.lastContact : " · контактов не было") : undefined}
        onClose={() => setMenuId(null)}
      >
        {menu && (
          <>
            {menu.lastContactText && <p className="muted px-4 pb-2 text-sm">{menu.lastContactText}</p>}
            <Link href={"/contracts/" + menu.id} onClick={() => setMenuId(null)} className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-[15px] dark:border-emerald-400/10">📄<span className="flex-1">Открыть договор</span><span className="text-slate-300">›</span></Link>
            <Link href={"/clients/" + menu.clientId} onClick={() => setMenuId(null)} className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-[15px] dark:border-emerald-400/10">👤<span className="flex-1">Карточка клиента</span><span className="text-slate-300">›</span></Link>
            <a href={"https://wa.me/" + menu.phone} target="_blank" rel="noreferrer" onClick={() => setMenuId(null)} className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-[15px] dark:border-emerald-400/10">💬<span className="flex-1">Открыть чат WhatsApp</span><span className="text-slate-300">›</span></a>
            <button
              type="button"
              onClick={() => {
                setContactId(menu.id);
                setMenuId(null);
              }}
              className="flex w-full items-center gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-left text-[15px] dark:border-emerald-400/10"
            >
              📝<span className="flex-1">Записать контакт / обещание</span><span className="text-slate-300">›</span>
            </button>
          </>
        )}
      </ActionSheet>

      <ActionSheet open={!!contact} title={contact ? "Контакт: " + contact.name : ""} subtitle={contact?.number} onClose={() => setContactId(null)}>
        {contact && (
          <form action={addContact.bind(null, contact.id)} className="space-y-3 px-4 pb-4 pt-1">
            <input type="hidden" name="back" value={backBase + "?tab=" + tab} />
            <label className="block">
              <span className="label">Тип контакта</span>
              <select name="type" defaultValue="PROMISE" className="input">
                <option value="PROMISE">Обещал оплатить</option>
                <option value="CALL">Звонок</option>
                <option value="MESSAGE">Сообщение</option>
                <option value="VISIT">Встреча</option>
                <option value="NOTE">Заметка</option>
              </select>
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="label">Дата обещания</span>
                <input type="date" name="promiseDate" defaultValue={todayIso} className="input" />
              </label>
              <label className="block">
                <span className="label">Сумма, ₽</span>
                <input name="promiseAmount" inputMode="decimal" placeholder="Необязательно" className="input" />
              </label>
            </div>
            <label className="block">
              <span className="label">Комментарий</span>
              <textarea name="text" rows={2} placeholder="О чём договорились" className="input" />
            </label>
            <SubmitButton>Сохранить</SubmitButton>
          </form>
        )}
      </ActionSheet>
    </div>
  );
}
