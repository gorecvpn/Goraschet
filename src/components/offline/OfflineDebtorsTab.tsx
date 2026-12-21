"use client";

import { useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import {
  createOfflineDebtorContactOp,
  createOfflineWhatsappReminderOp,
  type OfflineContactType,
  type OfflineContract,
} from "@/lib/offlineSyncPure";
import { formatRub, parseRub } from "@/lib/money";
import {
  CONTACT_TYPE_LABELS,
  formatIsoDateRu,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

type DebtorTab = "all" | "call" | "nocontact" | "promises" | "broken" | "today";
type DebtorSort = "risk" | "sum" | "days" | "name";
type BucketFilter = "all" | "1-7" | "8-30" | "31-90" | "90+";

export function OfflineDebtorsTab({ ctx }: { ctx: OfflineViewCtx }) {
  const { snapshot, enqueueOp, showNotice, startPaymentFor } = ctx;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const today = todayLocalIso();

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<DebtorTab>("all");
  const [sort, setSort] = useState<DebtorSort>("risk");
  const [bucket, setBucket] = useState<BucketFilter>("all");

  // Contact / Promise Modal State
  const [contactContract, setContactContract] = useState<OfflineContract | null>(null);
  const [contactType, setContactType] = useState<OfflineContactType>("CALL");
  const [contactText, setContactText] = useState("");
  const [promiseDate, setPromiseDate] = useState("");
  const [promiseAmountStr, setPromiseAmountStr] = useState("");

  const contactsByContract = useMemo(() => {
    const map = new Map<string, NonNullable<OfflineViewCtx["snapshot"]["contacts"]>>();
    for (const c of snapshot.contacts ?? []) {
      const arr = map.get(c.contractId) ?? [];
      arr.push(c);
      map.set(c.contractId, arr);
    }
    return map;
  }, [snapshot.contacts]);

  const enriched = useMemo(() => {
    return snapshot.contracts
      .filter((c) => c.status === "ACTIVE" && (c.isOverdue || c.nextDueDate === today))
      .map((c) => {
        const logs = contactsByContract.get(c.id) ?? [];
        const latest = logs[0] ?? null;
        const latestPromise = logs.find((l) => l.promiseDate) ?? null;
        const hasActivePromise = Boolean(latestPromise?.promiseDate && latestPromise.promiseDate >= today);
        const broken = Boolean(c.isOverdue && latestPromise?.promiseDate && latestPromise.promiseDate < today);
        const noContact = c.isOverdue && logs.length === 0;
        const inCall = c.isOverdue && (!latest || latest.createdAt.slice(0, 10) < today);
        const inToday = c.nextDueDate === today;
        const risk = c.daysOverdue * 10 + Math.round(c.overdueAmount / 100000) + (broken ? 100 : 0);
        return {
          contract: c,
          latest,
          latestPromise,
          hasActivePromise,
          broken,
          noContact,
          inCall,
          inToday,
          risk,
        };
      });
  }, [snapshot.contracts, contactsByContract, today]);

  const buckets = useMemo(() => {
    const overdueOnly = enriched.filter((r) => r.contract.isOverdue);
    return {
      b1: overdueOnly.filter((r) => r.contract.daysOverdue >= 1 && r.contract.daysOverdue <= 7),
      b2: overdueOnly.filter((r) => r.contract.daysOverdue >= 8 && r.contract.daysOverdue <= 30),
      b3: overdueOnly.filter((r) => r.contract.daysOverdue >= 31 && r.contract.daysOverdue <= 90),
      b4: overdueOnly.filter((r) => r.contract.daysOverdue > 90),
    };
  }, [enriched]);

  const tabCounts = useMemo(
    () => ({
      all: enriched.filter((r) => r.contract.isOverdue).length,
      call: enriched.filter((r) => r.inCall).length,
      nocontact: enriched.filter((r) => r.noContact).length,
      promises: enriched.filter((r) => r.hasActivePromise).length,
      broken: enriched.filter((r) => r.broken).length,
      today: enriched.filter((r) => r.inToday).length,
    }),
    [enriched],
  );

  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return enriched
      .filter((r) => {
        if (tab === "all" && !r.contract.isOverdue) return false;
        if (tab === "call" && !r.inCall) return false;
        if (tab === "nocontact" && !r.noContact) return false;
        if (tab === "promises" && !r.hasActivePromise) return false;
        if (tab === "broken" && !r.broken) return false;
        if (tab === "today" && !r.inToday) return false;

        if (bucket === "1-7" && (r.contract.daysOverdue < 1 || r.contract.daysOverdue > 7)) return false;
        if (bucket === "8-30" && (r.contract.daysOverdue < 8 || r.contract.daysOverdue > 30)) return false;
        if (bucket === "31-90" && (r.contract.daysOverdue < 31 || r.contract.daysOverdue > 90)) return false;
        if (bucket === "90+" && r.contract.daysOverdue <= 90) return false;

        if (!s) return true;
        return (
          r.contract.clientName.toLowerCase().includes(s) ||
          r.contract.clientPhone.toLowerCase().includes(s) ||
          r.contract.productName.toLowerCase().includes(s) ||
          String(r.contract.number).includes(s)
        );
      })
      .sort((a, b) => {
        if (sort === "sum") return b.contract.overdueAmount - a.contract.overdueAmount;
        if (sort === "days") return b.contract.daysOverdue - a.contract.daysOverdue;
        if (sort === "name") return a.contract.clientName.localeCompare(b.contract.clientName, "ru");
        return b.risk - a.risk;
      });
  }, [enriched, tab, bucket, q, sort]);

  async function onSubmitContact(e: FormEvent) {
    e.preventDefault();
    if (!contactContract) return;
    try {
      const pAmt = promiseAmountStr.trim() ? parseRub(promiseAmountStr) : undefined;
      const op = createOfflineDebtorContactOp({
        contractId: contactContract.id,
        contractNumber: contactContract.number,
        clientName: contactContract.clientName,
        type: contactType,
        text: contactText,
        promiseDate: promiseDate || undefined,
        promiseAmount: pAmt && pAmt > 0 ? pAmt : undefined,
      });
      const ok = await enqueueOp(op, `Контакт по договору ${prefix}${contactContract.number} сохранён`);
      if (ok) {
        setContactContract(null);
        setContactText("");
        setPromiseDate("");
        setPromiseAmountStr("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка сохранения контакта");
    }
  }

  async function queueWhatsapp(c: OfflineContract) {
    try {
      const text = `Здравствуйте, ${c.clientName}! По договору №${c.number} есть неоплаченная сумма ${formatRub(c.overdueAmount || c.nextDueAmount)}. Пожалуйста, свяжитесь с нами. ${snapshot.orgName}`;
      const op = createOfflineWhatsappReminderOp({
        contractId: c.id,
        contractNumber: c.number,
        clientPhone: c.clientPhone,
        clientName: c.clientName,
        text,
      });
      await enqueueOp(op, `Напоминание WhatsApp для ${c.clientName} поставлено в очередь`);
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка");
    }
  }

  const totalOverdue = enriched.filter((r) => r.contract.isOverdue).reduce((s, r) => s + r.contract.overdueAmount, 0);

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">Должники</h1>
        <p className="text-xs text-slate-500">
          Всего просрочено: <strong className="text-rose-600">{formatRub(totalOverdue)}</strong> · {tabCounts.all} дог.
        </p>
      </div>

      {/* 4 Overdue Buckets */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {(
          [
            ["1-7", "1–7 дн.", buckets.b1],
            ["8-30", "8–30 дн.", buckets.b2],
            ["31-90", "31–90 дн.", buckets.b3],
            ["90+", "90+ дн.", buckets.b4],
          ] as const
        ).map(([key, label, list]) => {
          const sum = list.reduce((s, r) => s + r.contract.overdueAmount, 0);
          const active = bucket === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setBucket(active ? "all" : key)}
              className={`card p-3 text-left transition ${active ? "ring-2 ring-emerald-500" : ""}`}
            >
              <div className="text-[11px] text-slate-500">{label} ({list.length})</div>
              <div className="mt-0.5 text-sm font-bold text-rose-600">{formatRub(sum)}</div>
            </button>
          );
        })}
      </div>

      {/* 6 Tabs matching DebtorsList.tsx */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["all", "Все", tabCounts.all],
            ["call", "Обзвон", tabCounts.call],
            ["nocontact", "Без контакта", tabCounts.nocontact],
            ["promises", "Обещания", tabCounts.promises],
            ["broken", "Сорванные", tabCounts.broken],
            ["today", "Сегодня", tabCounts.today],
          ] as const
        ).map(([id, label, cnt]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={
              tab === id
                ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white"
                : "rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs text-slate-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
            }
          >
            {label} ({cnt})
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex-1 min-w-[200px]">
          <SearchBox value={q} onChange={setQ} placeholder="Поиск должника по ФИО, телефону, договору..." />
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value as DebtorSort)} className="input w-auto">
          <option value="risk">По риску</option>
          <option value="sum">По сумме</option>
          <option value="days">По дням</option>
          <option value="name">По имени</option>
        </select>
      </div>

      {/* Contact / Promise Form */}
      {contactContract && (
        <form onSubmit={onSubmitContact} className="card grid gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">
              Контакт: {contactContract.clientName} ({prefix}{contactContract.number})
            </h2>
            <button type="button" onClick={() => setContactContract(null)} className="text-xs text-slate-500">
              Закрыть
            </button>
          </div>
          <label className="block">
            <span className="label">Тип контакта</span>
            <select value={contactType} onChange={(e) => setContactType(e.target.value as OfflineContactType)} className="input">
              <option value="CALL">Звонок</option>
              <option value="MESSAGE">Сообщение</option>
              <option value="VISIT">Визит</option>
              <option value="PROMISE">Обещание оплаты</option>
              <option value="NOTE">Заметка</option>
            </select>
          </label>
          <label className="block">
            <span className="label">Дата обещания (если есть)</span>
            <input type="date" value={promiseDate} onChange={(e) => setPromiseDate(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="label">Обещанная сумма, ₽</span>
            <input inputMode="decimal" value={promiseAmountStr} onChange={(e) => setPromiseAmountStr(e.target.value)} className="input" placeholder="0" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Комментарий</span>
            <textarea rows={2} value={contactText} onChange={(e) => setContactText(e.target.value)} className="input" placeholder="Итог разговора..." />
          </label>
          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" className="btn px-4 py-2 text-xs">Сохранить контакт</button>
            <button type="button" onClick={() => setContactContract(null)} className="btn-sec px-4 py-2 text-xs">Отмена</button>
          </div>
        </form>
      )}

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {rows.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Должников в этой категории нет</p>
        ) : (
          rows.map(({ contract: c, latest, latestPromise, broken }) => (
            <div key={c.id} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-slate-900 dark:text-emerald-50">{c.clientName}</span>
                  <span className="text-xs text-slate-400">{prefix}{c.number}</span>
                  {c.isOverdue && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700">
                      {c.daysOverdue} дн.
                    </span>
                  )}
                  {broken && (
                    <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">
                      Сорвано обещание
                    </span>
                  )}
                </div>
                <div className="text-xs text-slate-500">
                  {c.productName} · <a href={`tel:${c.clientPhone}`} className="underline">{c.clientPhone}</a>
                </div>
                {latest && (
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    Последний контакт ({CONTACT_TYPE_LABELS[latest.type] ?? latest.type}, {formatIsoDateRu(latest.createdAt)}): {latest.text || "—"}
                  </div>
                )}
                {latestPromise?.promiseDate && (
                  <div className="text-[11px] text-amber-700 dark:text-amber-300">
                    Обещание до {formatIsoDateRu(latestPromise.promiseDate)}
                    {latestPromise.promiseAmount ? ` · ${formatRub(latestPromise.promiseAmount)}` : ""}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                <span className="mr-1 text-sm font-bold text-rose-600">
                  {formatRub(c.overdueAmount || c.nextDueAmount)}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setContactContract(c);
                    setContactType("CALL");
                  }}
                  className="btn-sec px-2.5 py-1 text-xs"
                >
                  Контакт
                </button>
                <button
                  type="button"
                  onClick={() => queueWhatsapp(c)}
                  className="btn-sec px-2.5 py-1 text-xs"
                >
                  WhatsApp
                </button>
                {snapshot.canTakePayments && (
                  <button
                    type="button"
                    onClick={() => startPaymentFor(c.id, c.overdueAmount || c.nextDueAmount)}
                    className="btn px-2.5 py-1 text-xs"
                  >
                    Оплата
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
