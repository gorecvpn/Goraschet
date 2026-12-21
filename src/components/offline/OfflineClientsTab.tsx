"use client";

import { useEffect, useMemo, useState } from "react";
import { createOfflineClientCreateOp, createOfflineClientUpdateOp } from "@/lib/offlineSyncPure";
import { formatRub } from "@/lib/money";
import { AppLink } from "@/components/AppNavigationContext";
import { Badge, Money, PageHeader } from "@/components/ui";
import { ListCard, ListEmpty } from "@/components/lists/ListKit";
import { ClientsList } from "@/components/lists/ClientsList";
import { ClientDetailView } from "@/components/details/ClientDetailView";
import { buildClientRowsFromSnapshot } from "@/lib/offlineViewAdapters";
import {
  CONTACT_TYPE_LABELS,
  calcAgeYears,
  daysDeltaLabel,
  formatIsoDateRu,
  formatPhoneRu,
  lastEditedLabelFor,
  todayLocalIso,
  type OfflineViewCtx,
} from "./offlineHelpers";

function pluralContractsDat(n: number): string {
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return "договору";
  return "договорам";
}

export function OfflineClientsTab({
  ctx,
  initialClientId,
  initialCreate,
  onClearInitial,
}: {
  ctx: OfflineViewCtx;
  initialClientId?: string | null;
  initialCreate?: boolean;
  onClearInitial?: () => void;
}) {
  const {
    snapshot,
    enqueueOp,
    showNotice,
    openContractDetail,
    openContractWithPrefill,
  } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "№";
  const staff = snapshot.staff ?? [];
  const today = todayLocalIso();

  const [showCreate, setShowCreate] = useState(Boolean(initialCreate));
  const [selectedId, setSelectedId] = useState<string | null>(initialClientId ?? null);

  useEffect(() => {
    setSelectedId(initialClientId ?? null);
  }, [initialClientId]);

  useEffect(() => {
    if (initialCreate) {
      setShowCreate(true);
      setSelectedId(null);
      onClearInitial?.();
    }
  }, [initialCreate, onClearInitial]);

  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [phone2, setPhone2] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [birthDate, setBirthDate] = useState("");
  const [workplace, setWorkplace] = useState("");
  const [address, setAddress] = useState("");
  const [guarantor, setGuarantor] = useState("");
  const [managerId, setManagerId] = useState("");
  const [note, setNote] = useState("");
  const [passport, setPassport] = useState("");
  const [passportIssuedBy, setPassportIssuedBy] = useState("");
  const [passportIssuedAt, setPassportIssuedAt] = useState("");
  const [passportCode, setPassportCode] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // Edit form state
  const [eFullName, setEFullName] = useState("");
  const [ePhone, setEPhone] = useState("");
  const [ePhone2, setEPhone2] = useState("");
  const [eTelegramChatId, setETelegramChatId] = useState("");
  const [eBirthDate, setEBirthDate] = useState("");
  const [eWorkplace, setEWorkplace] = useState("");
  const [eAddress, setEAddress] = useState("");
  const [eGuarantor, setEGuarantor] = useState("");
  const [eManagerId, setEManagerId] = useState("");
  const [eNote, setENote] = useState("");

  const blacklistPhones = useMemo(() => {
    const s = new Set<string>();
    for (const b of snapshot.blacklist ?? []) {
      const d = (b.phone ?? "").replace(/\D/g, "");
      if (d) s.add(d);
    }
    return s;
  }, [snapshot]);

  const enriched = useMemo(() => {
    const byClient = new Map<string, typeof snapshot.contracts>();
    for (const c of snapshot.contracts) {
      const arr = byClient.get(c.clientId) ?? [];
      arr.push(c);
      byClient.set(c.clientId, arr);
    }
    return snapshot.clients.map((cl) => {
      const contracts = byClient.get(cl.id) ?? [];
      const active = contracts.filter((c) => c.status === "ACTIVE");
      const remaining = active.reduce((s, c) => s + c.remainingAmount, 0);
      const overdue = active.reduce((s, c) => s + c.overdueAmount, 0);
      const digits = cl.phone.replace(/\D/g, "");
      const blacklisted = digits ? blacklistPhones.has(digits) : false;
      return {
        client: cl,
        contracts,
        activeCount: active.length,
        dealsCount: contracts.length,
        remaining,
        overdue,
        blacklisted,
        hasGuarantor: Boolean(cl.guarantor?.trim()),
        phoneFmt: formatPhoneRu(cl.phone),
      };
    });
  }, [snapshot.clients, snapshot.contracts, blacklistPhones]);

  const selectedEntry = useMemo(
    () => enriched.find((r) => r.client.id === selectedId) ?? null,
    [enriched, selectedId],
  );

  useEffect(() => {
    if (!selectedEntry) return;
    const cl = selectedEntry.client;
    setEFullName(cl.fullName);
    setEPhone(cl.phone);
    setEPhone2(cl.phone2 ?? "");
    setETelegramChatId(cl.telegramChatId ?? "");
    setEBirthDate(cl.birthDate ?? "");
    setEWorkplace(cl.workplace ?? "");
    setEAddress(cl.address ?? "");
    setEGuarantor(cl.guarantor ?? "");
    setEManagerId(cl.managerId ?? "");
    setENote(cl.note ?? "");
  }, [selectedEntry]);

  useEffect(() => {
    if (selectedEntry) {
      const cl = selectedEntry.client;
      setEFullName(cl.fullName);
      setEPhone(cl.phone);
      setEPhone2(cl.phone2 ?? "");
      setETelegramChatId(cl.telegramChatId ?? "");
      setEBirthDate(cl.birthDate ?? "");
      setEWorkplace(cl.workplace ?? "");
      setEAddress(cl.address ?? "");
      setEGuarantor(cl.guarantor ?? "");
      setEManagerId(cl.managerId ?? "");
      setENote(cl.note ?? "");
    }
  }, [selectedEntry]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim() || !phone.trim()) {
      showNotice("err", "Укажите ФИО и телефон клиента");
      return;
    }
    setSubmitting(true);
    try {
      const passportIssuedParts = [passportIssuedBy.trim(), passportIssuedAt, passportCode.trim()].filter(Boolean);
      const op = createOfflineClientCreateOp({
        fullName: fullName.trim(),
        phone: phone.trim(),
        phone2: phone2.trim() || undefined,
        telegramChatId: telegramChatId.trim() || undefined,
        birthDate: birthDate || undefined,
        workplace: workplace.trim() || undefined,
        address: address.trim() || undefined,
        guarantor: guarantor.trim() || undefined,
        managerId: managerId || undefined,
        note: note.trim() || undefined,
        passport: passport.trim() || undefined,
        passportIssued: passportIssuedParts.length ? passportIssuedParts.join(" · ") : undefined,
      });
      const ok = await enqueueOp(op, `Клиент ${fullName.trim()} добавлен`);
      if (ok) {
        setFullName("");
        setPhone("");
        setPhone2("");
        setTelegramChatId("");
        setBirthDate("");
        setWorkplace("");
        setAddress("");
        setGuarantor("");
        setManagerId("");
        setNote("");
        setPassport("");
        setPassportIssuedBy("");
        setPassportIssuedAt("");
        setPassportCode("");
        setShowCreate(false);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEntry) return;
    if (!eFullName.trim() || !ePhone.trim()) {
      showNotice("err", "Укажите ФИО и телефон");
      return;
    }
    setSubmitting(true);
    try {
      const op = createOfflineClientUpdateOp({
        clientId: selectedEntry.client.id,
        fullName: eFullName.trim(),
        phone: ePhone.trim(),
        phone2: ePhone2.trim() || undefined,
        telegramChatId: eTelegramChatId.trim() || undefined,
        birthDate: eBirthDate || undefined,
        workplace: eWorkplace.trim() || undefined,
        address: eAddress.trim() || undefined,
        guarantor: eGuarantor.trim() || undefined,
        managerId: eManagerId || undefined,
        note: eNote.trim() || undefined,
      });
      await enqueueOp(op, "Данные клиента обновлены");
    } finally {
      setSubmitting(false);
    }
  };


  const clientRows = useMemo(
    () => buildClientRowsFromSnapshot(snapshot, typeof window !== "undefined" ? window.location.origin : ""),
    [snapshot],
  );

  // ==================== CLIENT DETAIL VIEW (/clients/[id]) ====================
  if (selectedEntry) {
    const cl = selectedEntry.client;
    const contracts = selectedEntry.contracts;
    const activeContracts = contracts.filter((c) => c.status === "ACTIVE");
    const contractIds = new Set(contracts.map((c) => c.id));
    const payments = (snapshot.recentPayments ?? []).filter((p) => contractIds.has(p.contractId));
    const contacts = (snapshot.contacts ?? []).filter((cnt) => contractIds.has(cnt.contractId));

    const age = calcAgeYears(cl.birthDate);
    const phoneDigits = cl.phone.replace(/\D/g, "");
    const lastEdited = lastEditedLabelFor(snapshot, "Client", cl.id);

    let nextDue: { dueDate: string; amount: number; contractId: string } | null = null;
    for (const c of activeContracts) {
      if (c.nextDueDate && c.nextDueAmount > 0) {
        if (!nextDue || c.nextDueDate < nextDue.dueDate) {
          nextDue = { dueDate: c.nextDueDate, amount: c.nextDueAmount, contractId: c.id };
        }
      }
    }
    const nextDelta = nextDue ? daysDeltaLabel(nextDue.dueDate, today) : null;

    let onTimeCount = 0;
    const lateCount = 0;
    let unpaidCount = 0;
    for (const c of contracts) {
      for (const s of c.schedule ?? []) {
        if (s.dueDate <= today) {
          if (s.paidAmount >= s.amount) onTimeCount += 1;
          else unpaidCount += 1;
        } else if (s.paidAmount >= s.amount) {
          onTimeCount += 1;
        }
      }
    }
    const dueTotal = onTimeCount + lateCount + unpaidCount;
    const onTimePct = dueTotal > 0 ? Math.round((onTimeCount * 100) / dueTotal) : null;
    const gradeLabel =
      onTimePct === null ? "Новый" : onTimePct >= 90 ? "Отличный" : onTimePct >= 70 ? "Хороший" : "Рисковый";
    const gradeTone: "green" | "blue" | "amber" | "red" =
      onTimePct === null ? "blue" : onTimePct >= 90 ? "green" : onTimePct >= 70 ? "amber" : "red";

    const cabinetUrl =
      (typeof window !== "undefined" ? window.location.origin : "https://goraschet.ru") + "/clients/" + cl.id;
    const waGreetingUrl = "https://wa.me/" + phoneDigits;
    const firstActiveId = activeContracts[0]?.id ?? null;
    const payHref =
      snapshot.canTakePayments && firstActiveId
        ? "/payments/new?contractId=" + firstActiveId
        : null;
    const blacklistHref =
      "/blacklist?fullName=" + encodeURIComponent(cl.fullName) + "&phone=" + encodeURIComponent(cl.phone);

    return (
      <ClientDetailView
        key={cl.id}
        syncUrl={false}
        clientId={cl.id}
        fullName={cl.fullName}
        phoneFormatted={formatPhoneRu(cl.phone)}
        phoneRaw={phoneDigits}
        age={age}
        createdLabel={cl.createdAt ? formatIsoDateRu(cl.createdAt) : "—"}
        managerName={cl.managerName ?? null}
        blacklisted={selectedEntry.blacklisted}
        cabinetUrl={cabinetUrl}
        waGreetingUrl={waGreetingUrl}
        payHref={payHref}
        canManage={canManage}
        blacklistHref={blacklistHref}
        counts={{
          contracts: contracts.length,
          payments: payments.length,
          work: contacts.length,
        }}
        overview={
          <div className="space-y-3.5">
            {/* Unified summary card */}
            <section className="card overflow-hidden !p-0">
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="muted text-xs font-medium">Остаток долга</span>
                  {selectedEntry.overdue > 0 && (
                    <Badge tone="red">
                      просрочено <Money v={selectedEntry.overdue} />
                    </Badge>
                  )}
                </div>
                <Money v={selectedEntry.remaining} className="mt-1 block text-3xl font-bold tracking-tight" />
                <p className="muted mt-0.5 text-xs">
                  {activeContracts.length > 0
                    ? `по ${activeContracts.length} ${pluralContractsDat(activeContracts.length)}`
                    : "нет активных договоров"}
                </p>
                {lastEdited && (
                  <p className="mt-2 text-[11px] text-[#567164] dark:text-emerald-200/55">{lastEdited}</p>
                )}
              </div>
              <div className="grid grid-cols-2 divide-x divide-[#0f2d1e]/[0.07] border-t border-[#0f2d1e]/[0.07] dark:divide-emerald-400/15 dark:border-emerald-400/15">
                <div className="p-4">
                  <div className="muted text-xs">Следующий платёж</div>
                  {nextDue ? (
                    <>
                      <Money v={nextDue.amount} className="mt-1 block text-lg font-bold tracking-tight sm:text-xl" />
                      <p
                        className={
                          "mt-0.5 truncate text-xs " +
                          (nextDelta?.overdue ? "font-medium text-rose-600 dark:text-rose-400" : "muted")
                        }
                      >
                        {formatIsoDateRu(nextDue.dueDate)} · {nextDelta?.text}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                      <p className="muted mt-0.5 text-xs">график закрыт</p>
                    </>
                  )}
                </div>
                <div className="p-4">
                  <div className="muted text-xs">Платит в срок</div>
                  {onTimePct != null ? (
                    <>
                      <div className="mt-1 text-lg font-bold tracking-tight sm:text-xl">{onTimePct}%</div>
                      <p className="muted mt-0.5 truncate text-xs">
                        {onTimeCount} из {dueTotal} · {gradeLabel}
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="mt-1 text-lg font-bold sm:text-xl">—</div>
                      <p className="muted mt-0.5 text-xs">нет наступивших взносов</p>
                    </>
                  )}
                </div>
              </div>
            </section>

            {/* Contracts preview card */}
            <ListCard>
              <div className="flex items-center justify-between gap-2 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300">
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                      <path d="M14 2v6h6M8 13h8M8 17h5" />
                    </svg>
                  </span>
                  <h2 className="text-sm font-semibold text-[#0d2118] dark:text-white">Договоры</h2>
                </div>
                {canManage && (
                  <button
                    type="button"
                    onClick={() => openContractWithPrefill({ clientId: cl.id })}
                    className="text-xs font-semibold text-[#148f47] hover:underline dark:text-emerald-300"
                  >
                    + Новый
                  </button>
                )}
              </div>
              {contracts.length === 0 ? (
                <div className="border-t border-[#0f2d1e]/[0.06] px-4 py-6 text-center text-xs text-slate-500">
                  Договоров пока нет
                </div>
              ) : (
                contracts.slice(0, 3).map((k) => (
                  <button
                    key={k.id}
                    type="button"
                    onClick={() => openContractDetail(k.id)}
                    className="flex w-full items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-left transition hover:bg-[#f4fbf7] active:bg-[#eaf6ef] dark:border-emerald-400/15 dark:hover:bg-emerald-950/35"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold tracking-tight text-[#0d2118] dark:text-white">
                          {prefix}
                          {k.number}
                        </span>
                        {k.isOverdue && k.status === "ACTIVE" ? (
                          <Badge tone="red">просрочка {k.daysOverdue} дн.</Badge>
                        ) : k.status !== "ACTIVE" ? (
                          <Badge tone="blue">Закрыт</Badge>
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-slate-600 dark:text-emerald-100/75">{k.productName}</p>
                      <p className="muted truncate text-xs">
                        {formatIsoDateRu(k.startDate)} · {k.months ?? 0} мес.
                        {k.monthlyPayment > 0 ? ` · ${formatRub(k.monthlyPayment)}/мес.` : ""}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 text-right">
                      <div>
                        <div className="muted text-[11px] leading-tight">
                          {k.status === "ACTIVE" ? "остаток" : "сумма"}
                        </div>
                        <Money
                          v={k.status === "ACTIVE" ? k.remainingAmount : k.totalAmount}
                          className={
                            "text-sm font-semibold " +
                            (k.isOverdue && k.status === "ACTIVE" ? "text-rose-600 dark:text-rose-400" : "")
                          }
                        />
                      </div>
                      <svg viewBox="0 0 24 24" className="size-4 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                    </div>
                  </button>
                ))
              )}
            </ListCard>

            {/* Payment discipline card */}
            <section className="card space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="flex size-7 items-center justify-center rounded-lg bg-[#e6f3ec] text-[#148f47] dark:bg-emerald-950/70 dark:text-emerald-300">
                    <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9">
                      <path d="M22 12h-4l-3 9L9 3l-3 9H2" />
                    </svg>
                  </span>
                  <h2 className="text-sm font-semibold text-[#0d2118] dark:text-white">Платёжная дисциплина</h2>
                </div>
                <Badge tone={gradeTone}>{gradeLabel}</Badge>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-[#e6f3ec] dark:bg-emerald-950/70">
                <div
                  className="h-full rounded-full bg-[#19b965] transition-all"
                  style={{ width: (onTimePct ?? 100) + "%" }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-2xl bg-[#ecfdf3] px-2 py-2.5 dark:bg-emerald-950/50">
                  <div className="text-base font-bold text-[#148f47] dark:text-emerald-300">{onTimeCount}</div>
                  <div className="muted text-[11px]">в срок</div>
                </div>
                <div className="rounded-2xl bg-amber-50/90 px-2 py-2.5 dark:bg-amber-950/35">
                  <div className="text-base font-bold text-amber-700 dark:text-amber-300">{lateCount}</div>
                  <div className="muted text-[11px]">с опозданием</div>
                </div>
                <div className="rounded-2xl bg-rose-50/90 px-2 py-2.5 dark:bg-rose-950/35">
                  <div className="text-base font-bold text-rose-600 dark:text-rose-300">{unpaidCount}</div>
                  <div className="muted text-[11px]">не оплачено</div>
                </div>
              </div>
            </section>

            {/* Client cabinet card (no secret tokens stored in IndexedDB) */}
            <section className="card space-y-2.5">
              <h2 className="text-sm font-semibold text-[#0d2118] dark:text-white">Кабинет клиента</h2>
              <p className="muted text-xs">
                Клиент открывает по ссылке свой график и оплаты без пароля. Не публикуйте ссылку открыто.
              </p>
              <div className="truncate rounded-xl border border-[#0f2d1e]/[0.08] bg-[#f4fbf7] px-3 py-2 font-mono text-xs text-[#355245] dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-emerald-200/80">
                Ссылка кабинета доступна при подключении к сети (защищена от офлайн-кэша)
              </div>
              <div className="flex flex-wrap gap-2">
                {ctx.online && (
                  <a
                    href={"/clients/" + cl.id}
                    className="btn-sec btn-sm rounded-full px-3.5"
                  >
                    Открыть онлайн
                  </a>
                )}
                <a
                  href={"https://wa.me/" + phoneDigits}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-sec btn-sm rounded-full px-3.5"
                >
                  WhatsApp
                </a>
              </div>
            </section>
          </div>
        }
        contracts={
          <ListCard>
            {contracts.length === 0 ? (
              <ListEmpty>Договоров пока нет</ListEmpty>
            ) : (
              contracts.map((k) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => openContractDetail(k.id)}
                  className="flex w-full items-center justify-between gap-3 border-t border-[#0f2d1e]/[0.06] px-4 py-3.5 text-left first:border-t-0 hover:bg-[#f4fbf7] dark:border-emerald-400/10 dark:hover:bg-emerald-950/35"
                >
                  <div className="min-w-0">
                    <div className="font-semibold text-[#0d2118] dark:text-white">
                      {prefix}
                      {k.number} · {k.productName}
                    </div>
                    <div className="muted text-xs">
                      {formatIsoDateRu(k.startDate)} · {k.months ?? 0} мес. · итого {formatRub(k.totalAmount)}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <Money
                      v={k.status === "ACTIVE" ? k.remainingAmount : k.totalAmount}
                      className={"text-sm font-bold " + (k.isOverdue ? "text-rose-600" : "")}
                    />
                    <div className="muted text-[11px]">{k.status === "ACTIVE" ? "остаток" : "закрыт"}</div>
                  </div>
                </button>
              ))
            )}
          </ListCard>
        }
        payments={
          <ListCard>
            {payments.length === 0 ? (
              <ListEmpty>Платежей пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {payments.map((p) => (
                  <AppLink
                    key={p.id}
                    href={"/payments/" + p.id + "/receipt"}
                    className="flex items-center justify-between gap-3 px-4 py-3 transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                        {prefix}
                        {p.contractNumber} · {formatIsoDateRu(p.date)}
                      </div>
                      <div className="muted text-xs">{p.cashboxName ?? "Касса"}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-bold text-[#148f47] dark:text-emerald-400">
                        +{formatRub(p.amount)}
                      </div>
                      <div className="muted text-[11px]">
                        {p.kind === "DOWN_PAYMENT" ? "первый взнос" : p.kind === "EARLY_PAYOFF" ? "досрочное" : "платёж"} · чек ›
                      </div>
                    </div>
                  </AppLink>
                ))}
              </div>
            )}
          </ListCard>
        }
        work={
          <ListCard>
            {contacts.length === 0 ? (
              <ListEmpty>Контактов по этому клиенту пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {contacts.map((cnt) => (
                  <div key={cnt.id} className="px-4 py-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0d2118] dark:text-white">
                        {CONTACT_TYPE_LABELS[cnt.type] ?? cnt.type}
                      </span>
                      <span className="muted text-xs">{formatIsoDateRu(cnt.createdAt)}</span>
                    </div>
                    {cnt.text && <p className="mt-1 text-xs text-slate-600 dark:text-emerald-100/75">{cnt.text}</p>}
                    {cnt.promiseDate && (
                      <p className="mt-1 text-xs font-medium text-amber-700 dark:text-amber-300">
                        Обещал {formatIsoDateRu(cnt.promiseDate)}
                        {cnt.promiseAmount ? ` · ${formatRub(cnt.promiseAmount)}` : ""}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ListCard>
        }
        data={
          <form onSubmit={handleUpdate} className="card space-y-3">
            <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Редактирование клиента</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="label">ФИО *</span>
                <input value={eFullName} onChange={(e) => setEFullName(e.target.value)} className="input" required />
              </label>
              <label className="block">
                <span className="label">Телефон *</span>
                <input value={ePhone} onChange={(e) => setEPhone(e.target.value)} className="input" required />
              </label>
              <label className="block">
                <span className="label">Доп. телефон</span>
                <input value={ePhone2} onChange={(e) => setEPhone2(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="label">Telegram Chat ID</span>
                <input value={eTelegramChatId} onChange={(e) => setETelegramChatId(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="label">Дата рождения</span>
                <input type="date" value={eBirthDate} onChange={(e) => setEBirthDate(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="label">Место работы</span>
                <input value={eWorkplace} onChange={(e) => setEWorkplace(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="label">Адрес</span>
                <input value={eAddress} onChange={(e) => setEAddress(e.target.value)} className="input" />
              </label>
              <label className="block">
                <span className="label">Поручитель</span>
                <input value={eGuarantor} onChange={(e) => setEGuarantor(e.target.value)} className="input" />
              </label>
              {staff.length > 0 && (
                <label className="block">
                  <span className="label">Менеджер</span>
                  <select value={eManagerId} onChange={(e) => setEManagerId(e.target.value)} className="input">
                    <option value="">Без менеджера</option>
                    {staff.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block sm:col-span-2">
                <span className="label">Заметки</span>
                <textarea rows={2} value={eNote} onChange={(e) => setENote(e.target.value)} className="input" />
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="submit" disabled={submitting} className="btn rounded-full px-5">
                {submitting ? "Сохранение..." : "Сохранить"}
              </button>
            </div>
          </form>
        }
      />
    );
  }

  // ==================== CLIENTS LIST VIEW (/clients) ====================
  return (
    <div className="space-y-4">
      <PageHeader
        title="Клиенты"
        subtitle={snapshot.clients.length + " в списке"}
        actions={
          canManage ? (
            <button
              type="button"
              onClick={() => setShowCreate((v) => !v)}
              className="btn rounded-full px-4"
            >
              {showCreate ? "Скрыть" : "+ Клиент"}
            </button>
          ) : undefined
        }
      />

      {showCreate && (
        <form onSubmit={handleCreate} className="card space-y-3">
          <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Новый клиент</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="label">ФИО *</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input" placeholder="Иванов Иван Иванович" required />
            </label>
            <label className="block">
              <span className="label">Телефон *</span>
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="input" placeholder="+7 999 000-00-00" required />
            </label>
            <label className="block">
              <span className="label">Доп. телефон</span>
              <input value={phone2} onChange={(e) => setPhone2(e.target.value)} className="input" placeholder="+7..." />
            </label>
            <label className="block">
              <span className="label">Telegram Chat ID</span>
              <input value={telegramChatId} onChange={(e) => setTelegramChatId(e.target.value)} className="input" placeholder="123456789" />
            </label>
            <label className="block">
              <span className="label">Серия и номер паспорта</span>
              <input value={passport} onChange={(e) => setPassport(e.target.value)} className="input" placeholder="1234 567890" />
            </label>
            <label className="block">
              <span className="label">Дата выдачи</span>
              <input type="date" value={passportIssuedAt} onChange={(e) => setPassportIssuedAt(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Кем выдан</span>
              <input value={passportIssuedBy} onChange={(e) => setPassportIssuedBy(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Код подразделения</span>
              <input value={passportCode} onChange={(e) => setPassportCode(e.target.value)} className="input" placeholder="000-000" />
            </label>
            <label className="block">
              <span className="label">Дата рождения</span>
              <input type="date" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Место работы</span>
              <input value={workplace} onChange={(e) => setWorkplace(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Адрес</span>
              <input value={address} onChange={(e) => setAddress(e.target.value)} className="input" />
            </label>
            <label className="block">
              <span className="label">Поручитель</span>
              <input value={guarantor} onChange={(e) => setGuarantor(e.target.value)} className="input" />
            </label>
            {staff.length > 0 && (
              <label className="block">
                <span className="label">Менеджер</span>
                <select value={managerId} onChange={(e) => setManagerId(e.target.value)} className="input">
                  <option value="">По умолчанию</option>
                  {staff.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="block sm:col-span-2">
              <span className="label">Заметки</span>
              <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="input" />
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreate(false)} className="btn-sec rounded-full px-4">
              Отмена
            </button>
            <button type="submit" disabled={submitting} className="btn rounded-full px-5">
              {submitting ? "Сохранение..." : "Создать клиента"}
            </button>
          </div>
        </form>
      )}

      <ClientsList
        rows={clientRows}
        canManage={canManage}
        canBlacklist={Boolean(snapshot.permissions?.blacklistEnabled)}
        removeFromBlacklist={async () => {
          showNotice("err", "Удаление из чёрного списка доступно при подключении к серверу");
        }}
      />
    </div>
  );
}
