"use client";

import { useMemo, useState, type FormEvent } from "react";
import {
  createOfflineDebtorContactOp,
  createOfflineWhatsappReminderOp,
  type OfflineContactType,
  type OfflineContract,
} from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import { Money, PageHeader } from "@/components/ui";
import {
  Avatar,
  FilterButton,
  ListCard,
  ListEmpty,
  ListFooter,
  Pill,
  PillRow,
  RowMenu,
  SearchBox,
  SortButton,
  matchQuery,
  rub,
} from "@/components/lists/ListKit";
import {
  formatIsoDateRu,
  formatPhoneRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

type DebtorSubTab = "all" | "call" | "nocontact" | "promised" | "broken" | "today";
type DebtorSort = "risk" | "sum" | "days" | "name";

const iconBtn =
  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#e6f3ec] text-sm text-[#148f47] transition hover:bg-[#d5ecdf] active:scale-95 dark:bg-emerald-950/70 dark:text-emerald-300";

export function OfflineDebtorsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const {
    snapshot,
    enqueueOp,
    showNotice,
    startPaymentFor,
    downloadCsv,
    openContractDetail,
    openClientDetail,
  } = ctx;
  const today = todayLocalIso();
  const prefix = snapshot.org?.contractPrefix ?? "Д-";

  const [subTab, setSubTab] = useState<DebtorSubTab>("all");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<DebtorSort>("risk");
  const [minDays, setMinDays] = useState(0);
  const [showMin, setShowMin] = useState(false);

  const [contactContract, setContactContract] = useState<OfflineContract | null>(null);
  const [contactType, setContactType] = useState<OfflineContactType>("PROMISE");
  const [contactText, setContactText] = useState("");
  const [promiseDate, setPromiseDate] = useState(today);
  const [promiseAmountStr, setPromiseAmountStr] = useState("");

  const contactsByContract = useMemo(() => {
    const map = new Map<string, NonNullable<typeof snapshot.contacts>>();
    for (const c of snapshot.contacts ?? []) {
      const list = map.get(c.contractId) ?? [];
      list.push(c);
      map.set(c.contractId, list);
    }
    return map;
  }, [snapshot.contacts]);

  const enriched = useMemo(() => {
    const active = snapshot.contracts.filter((c) => c.status === "ACTIVE");
    return active
      .filter(
        (c) =>
          c.isOverdue ||
          c.nextDueDate === today ||
          (c.schedule ?? []).some((s) => s.dueDate === today && s.paidAmount < s.amount),
      )
      .map((c) => {
        const logs = contactsByContract.get(c.id) ?? [];
        const latestPromise = logs.find((l) => l.type === "PROMISE" && l.promiseDate);
        const lastLog = logs[0] ?? null;
        const hasPromise = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate >= today);
        const brokenPromise = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate < today && c.isOverdue);
        const dueToday =
          c.nextDueDate === today ||
          (c.schedule ?? []).some((s) => s.dueDate === today && s.paidAmount < s.amount);
        const noContact = c.isOverdue && logs.length === 0;
        const callToday = c.isOverdue && (brokenPromise || noContact || latestPromise?.promiseDate === today);
        return {
          c,
          logs,
          lastLog,
          latestPromise,
          hasPromise,
          brokenPromise,
          dueToday,
          noContact,
          callToday,
          phoneDigits: c.clientPhone.replace(/\D/g, ""),
          phoneFmt: formatPhoneRu(c.clientPhone),
        };
      });
  }, [snapshot.contracts, contactsByContract, today]);

  const overdueOnly = useMemo(() => enriched.filter((e) => e.c.isOverdue), [enriched]);
  const totalOverdue = useMemo(
    () => overdueOnly.reduce((s, e) => s + e.c.overdueAmount, 0),
    [overdueOnly],
  );

  const buckets = useMemo(() => {
    let b1 = 0;
    let b2 = 0;
    let b3 = 0;
    let b4 = 0;
    for (const { c } of overdueOnly) {
      if (c.daysOverdue <= 7) b1 += c.overdueAmount;
      else if (c.daysOverdue <= 30) b2 += c.overdueAmount;
      else if (c.daysOverdue <= 90) b3 += c.overdueAmount;
      else b4 += c.overdueAmount;
    }
    return { b1, b2, b3, b4 };
  }, [overdueOnly]);

  const counts = useMemo(
    () => ({
      all: overdueOnly.length,
      call: enriched.filter((e) => e.callToday).length,
      nocontact: enriched.filter((e) => e.noContact).length,
      promised: enriched.filter((e) => e.hasPromise).length,
      broken: enriched.filter((e) => e.brokenPromise).length,
      today: enriched.filter((e) => e.dueToday).length,
    }),
    [enriched, overdueOnly],
  );

  const rows = useMemo(() => {
    return enriched
      .filter((e) => {
        if (subTab === "all" && !e.c.isOverdue) return false;
        if (subTab === "call" && !e.callToday) return false;
        if (subTab === "nocontact" && !e.noContact) return false;
        if (subTab === "promised" && !e.hasPromise) return false;
        if (subTab === "broken" && !e.brokenPromise) return false;
        if (subTab === "today" && !e.dueToday) return false;
        if (minDays > 0 && e.c.daysOverdue < minDays) return false;
        return matchQuery(q, [e.c.clientName, e.c.clientPhone, e.phoneFmt, `${prefix}${e.c.number}`, String(e.c.number)]);
      })
      .sort((a, b) => {
        if (sort === "sum") return b.c.overdueAmount - a.c.overdueAmount;
        if (sort === "days") return b.c.daysOverdue - a.c.daysOverdue;
        if (sort === "name") return a.c.clientName.localeCompare(b.c.clientName, "ru");
        return (
          (b.brokenPromise ? 1 : 0) - (a.brokenPromise ? 1 : 0) ||
          b.c.daysOverdue - a.c.daysOverdue ||
          b.c.overdueAmount - a.c.overdueAmount
        );
      });
  }, [enriched, subTab, minDays, q, prefix, sort]);

  const sumShown = useMemo(
    () => rows.reduce((s, r) => s + (subTab === "today" ? r.c.nextDueAmount : r.c.overdueAmount), 0),
    [rows, subTab],
  );

  async function onSaveContact(e: FormEvent) {
    e.preventDefault();
    if (!contactContract) return;
    try {
      const pAmt = promiseAmountStr.trim() ? parseRub(promiseAmountStr) : undefined;
      const op = createOfflineDebtorContactOp({
        contractId: contactContract.id,
        clientName: contactContract.clientName,
        type: contactType,
        text: contactText,
        promiseDate: contactType === "PROMISE" && promiseDate ? promiseDate : undefined,
        promiseAmount: pAmt,
      });
      const ok = await enqueueOp(op, `Контакт по ${contactContract.clientName} записан`);
      if (ok) {
        setContactContract(null);
        setContactText("");
        setPromiseAmountStr("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка сохранения контакта");
    }
  }

  async function onQueueWhatsApp(c: OfflineContract) {
    try {
      const op = createOfflineWhatsappReminderOp({
        contractId: c.id,
        clientName: c.clientName,
        clientPhone: c.clientPhone,
        text: `Ассаляму алейкум, ${c.clientName}! Напоминаем об оплате по договору ${prefix}${c.number} (${formatRub(c.overdueAmount || c.nextDueAmount)}).`,
      });
      await enqueueOp(op, `WhatsApp-напоминание для ${c.clientName} поставлено в очередь`);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка постановки напоминания");
    }
  }

  const tabs: [DebtorSubTab, string][] = [
    ["all", "Все"],
    ["call", "Связаться сегодня"],
    ["nocontact", "Без контакта"],
    ["promised", "Обещали"],
    ["broken", "Нарушили"],
    ["today", "Сегодня"],
  ];

  return (
    <div className="space-y-4">
      <PageHeader
        title="Должники"
        subtitle={
          <>
            Всего просрочено: <Money v={totalOverdue} /> · без штрафов и пеней
          </>
        }
        actions={
          <button
            type="button"
            onClick={() => downloadCsv("debtors")}
            className="btn-sec rounded-full px-4"
          >
            Excel
          </button>
        }
      />

      {/* 4 white aging bucket cards (2x2 on mobile, 4-col on desktop) */}
      <div className="grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        <div className="card">
          <div className="muted text-xs font-medium">Просрочка 1–7 дн.</div>
          <div className="mt-1.5 text-lg font-bold tracking-tight text-[#0f241b] dark:text-white sm:text-2xl">
            <Money v={buckets.b1} />
          </div>
        </div>
        <div className="card">
          <div className="muted text-xs font-medium">Просрочка 8–30 дн.</div>
          <div className="mt-1.5 text-lg font-bold tracking-tight text-[#0f241b] dark:text-white sm:text-2xl">
            <Money v={buckets.b2} />
          </div>
        </div>
        <div className="card">
          <div className="muted text-xs font-medium">Просрочка 31–90 дн.</div>
          <div className="mt-1.5 text-lg font-bold tracking-tight text-[#0f241b] dark:text-white sm:text-2xl">
            <Money v={buckets.b3} />
          </div>
        </div>
        <div className="card">
          <div className="muted text-xs font-medium">Просрочка 90+ дн.</div>
          <div className="mt-1.5 text-lg font-bold tracking-tight text-[#0f241b] dark:text-white sm:text-2xl">
            <Money v={buckets.b4} />
          </div>
        </div>
      </div>

      {/* Search + Filter + Sort */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <SearchBox value={q} onChange={setQ} placeholder="Клиент, телефон, № договора" />
          <FilterButton
            active={minDays > 0 || showMin}
            onClick={() => setShowMin((v) => !v)}
            label="Просрочка от N дней"
          />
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
            <input
              type="number"
              min={0}
              value={minDays || ""}
              onChange={(e) => setMinDays(Math.max(0, parseInt(e.target.value, 10) || 0))}
              className="input w-24"
              aria-label="Дней просрочки"
            />
            <span className="muted">дней</span>
            {minDays > 0 && (
              <button type="button" className="btn-sec btn-sm rounded-full" onClick={() => setMinDays(0)}>
                Сбросить
              </button>
            )}
          </div>
        )}

        <PillRow>
          {tabs.map(([k, l]) => (
            <Pill key={k} active={subTab === k} onClick={() => setSubTab(k)} count={counts[k]}>
              {l}
            </Pill>
          ))}
        </PillRow>

        <ListCard>
          {rows.length === 0 ? (
            <ListEmpty>
              {subTab === "all" ? "Просрочек нет — все платят по графику" : "В этой вкладке записей нет"}
            </ListEmpty>
          ) : (
            <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {rows.map((r) => {
                const amt = subTab === "today" ? r.c.nextDueAmount : r.c.overdueAmount;
                const num = prefix + r.c.number;
                return (
                  <div key={r.c.id} className="py-3 pl-4 pr-1">
                    <div className="flex items-center">
                      <button
                        type="button"
                        onClick={() => openContractDetail(r.c.id)}
                        className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      >
                        <Avatar name={r.c.clientName} tone={r.c.overdueAmount > 0 ? "red" : "default"} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">
                            {r.c.clientName}
                          </span>
                          <span className="muted mt-0.5 block truncate text-sm">
                            <span className="font-medium text-[#148f47] dark:text-emerald-400">{num}</span>
                            {r.c.daysOverdue > 0 ? ` · просрочка ${r.c.daysOverdue} дн.` : " · платёж сегодня"}
                            {r.latestPromise?.promiseDate
                              ? (r.brokenPromise ? " · нарушил " : " · обещал ") + formatIsoDateRu(r.latestPromise.promiseDate)
                              : ""}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block text-[15px] font-semibold tabular-nums text-rose-600 dark:text-rose-400">
                            {rub(amt)}
                          </span>
                          <span className="muted block text-xs">
                            {subTab === "today" ? "к оплате" : "просрочено"}
                          </span>
                        </span>
                      </button>
                      <RowMenu
                        label={"Действия: " + r.c.clientName}
                        title={r.c.clientName}
                        subtitle={num + " · " + r.phoneFmt}
                        note={r.lastLog?.text || undefined}
                        items={[
                          { label: "Открыть договор", icon: "📄", onClick: () => openContractDetail(r.c.id) },
                          { label: "Карточка клиента", icon: "👤", onClick: () => openClientDetail(r.c.clientId) },
                          { label: "Открыть чат WhatsApp", href: "https://wa.me/" + r.phoneDigits, external: true, icon: "💬" },
                          { label: "Записать контакт / обещание", icon: "📝", onClick: () => setContactContract(r.c) },
                        ]}
                      />
                    </div>
                    <div className="mt-2 flex items-center gap-2 pl-[52px]">
                      <a href={"tel:+" + r.phoneDigits} className={iconBtn} aria-label={"Позвонить " + r.c.clientName} title="Позвонить">
                        ✆
                      </a>
                      <button
                        type="button"
                        onClick={() => void onQueueWhatsApp(r.c)}
                        className={iconBtn + " !text-xs font-bold"}
                        title="Отправить напоминание в WhatsApp"
                      >
                        WA
                      </button>
                      <button
                        type="button"
                        className="h-9 rounded-full bg-[#e6f3ec] px-3.5 text-sm font-medium text-[#148f47] transition hover:bg-[#d5ecdf] dark:bg-emerald-950/70 dark:text-emerald-300"
                        onClick={() => setContactContract(r.c)}
                      >
                        Контакт
                      </button>
                      {snapshot.canTakePayments && (
                        <button
                          type="button"
                          onClick={() => startPaymentFor(r.c.id, amt)}
                          className="btn btn-sm !h-9 !rounded-full"
                        >
                          Оплата
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <ListFooter
            left={<>Всего: {rows.length}</>}
            right={<span className="text-rose-600 dark:text-rose-400">{rub(sumShown)}</span>}
          />
        </ListCard>
      </div>

      {/* Contact / Promise modal */}
      {contactContract && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#06160f]/45 px-3 backdrop-blur-[2px]"
          onClick={(e) => {
            if (e.target === e.currentTarget) setContactContract(null);
          }}
        >
          <form onSubmit={onSaveContact} className="card w-full max-w-md space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-[#0d2118] dark:text-white">
                  Контакт: {contactContract.clientName}
                </h2>
                <p className="muted text-xs">
                  {prefix}
                  {contactContract.number}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setContactContract(null)}
                className="btn-sec btn-sm rounded-full px-3"
              >
                ✕
              </button>
            </div>
            <label className="block">
              <span className="label">Тип контакта</span>
              <select
                value={contactType}
                onChange={(e) => setContactType(e.target.value as OfflineContactType)}
                className="input"
              >
                <option value="PROMISE">Обещал оплатить</option>
                <option value="CALL">Звонок</option>
                <option value="MESSAGE">Сообщение</option>
                <option value="VISIT">Встреча</option>
                <option value="NOTE">Заметка</option>
              </select>
            </label>
            {contactType === "PROMISE" && (
              <div className="grid grid-cols-2 gap-2">
                <label className="block">
                  <span className="label">Дата обещания</span>
                  <input type="date" value={promiseDate} onChange={(e) => setPromiseDate(e.target.value)} className="input" />
                </label>
                <label className="block">
                  <span className="label">Сумма, ₽</span>
                  <input
                    inputMode="decimal"
                    value={promiseAmountStr}
                    onChange={(e) => setPromiseAmountStr(e.target.value)}
                    placeholder="Необязательно"
                    className="input"
                  />
                </label>
              </div>
            )}
            <label className="block">
              <span className="label">Комментарий</span>
              <textarea
                rows={2}
                value={contactText}
                onChange={(e) => setContactText(e.target.value)}
                placeholder="О чём договорились"
                className="input"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setContactContract(null)} className="btn-sec rounded-full px-4">
                Отмена
              </button>
              <button type="submit" className="btn rounded-full px-5">
                Сохранить
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
