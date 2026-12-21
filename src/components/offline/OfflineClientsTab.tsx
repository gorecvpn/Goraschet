"use client";

import { useEffect, useMemo, useState } from "react";
import { createOfflineClientCreateOp, createOfflineClientUpdateOp, type OfflineClient } from "@/lib/offlineSyncPure";
import { formatRub } from "@/lib/money";
import { Badge, Money, PageHeader } from "@/components/ui";
import {
  Avatar,
  FilterButton,
  ListCard,
  ListEmpty,
  ListFooter,
  Pill,
  PillRow,
  PillSelect,
  RowMenu,
  SearchBox,
  SortButton,
  dealsWord,
  matchQuery,
  rub,
  type SheetItem,
} from "@/components/lists/ListKit";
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

type ClientTab = "all" | "active" | "black";
type ClientSort = "debt" | "name" | "new";
type ClientRoleFilter = "all" | "buyer" | "guarantor";
type DetailTab = "overview" | "contracts" | "payments" | "work" | "data";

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
    startPaymentFor,
    openContractDetail,
    openContractWithPrefill,
    downloadCsv,
  } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const staff = snapshot.staff ?? [];
  const today = todayLocalIso();

  const [query, setQuery] = useState("");
  const [listTab, setListTab] = useState<ClientTab>("all");
  const [roleFilter, setRoleFilter] = useState<ClientRoleFilter>("all");
  const [sort, setSort] = useState<ClientSort>("debt");
  const [onlyLate, setOnlyLate] = useState(false);

  const [showCreate, setShowCreate] = useState(Boolean(initialCreate));
  const [selectedId, setSelectedId] = useState<string | null>(initialClientId ?? null);
  const [detailTab, setDetailTab] = useState<DetailTab>("overview");

  useEffect(() => {
    if (initialClientId) {
      setSelectedId(initialClientId);
      setDetailTab("overview");
      setShowCreate(false);
      onClearInitial?.();
    }
  }, [initialClientId, onClearInitial]);

  useEffect(() => {
    if (initialCreate) {
      setSelectedId(null);
      setShowCreate(true);
      onClearInitial?.();
    }
  }, [initialCreate, onClearInitial]);

  // Create form state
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
  }, [snapshot.blacklist]);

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

  const counts = useMemo(
    () => ({
      all: enriched.length,
      active: enriched.filter((r) => r.activeCount > 0).length,
      black: enriched.filter((r) => r.blacklisted).length,
    }),
    [enriched],
  );

  const filtered = useMemo(() => {
    return enriched
      .filter((r) => {
        if (!matchQuery(query, [r.client.fullName, r.client.phone, r.phoneFmt, r.client.address ?? ""])) {
          return false;
        }
        if (listTab === "black") return r.blacklisted;
        if (listTab === "active" && r.activeCount === 0) return false;
        if (onlyLate && r.overdue <= 0) return false;
        if (roleFilter === "buyer" && r.dealsCount === 0) return false;
        if (roleFilter === "guarantor" && !r.hasGuarantor) return false;
        return true;
      })
      .sort((a, b) => {
        if (sort === "name") return a.client.fullName.localeCompare(b.client.fullName, "ru");
        if (sort === "new") return (b.client.createdAt ?? "").localeCompare(a.client.createdAt ?? "");
        return b.remaining - a.remaining || a.client.fullName.localeCompare(b.client.fullName, "ru");
      });
  }, [enriched, query, listTab, onlyLate, roleFilter, sort]);

  const sumRemaining = useMemo(() => filtered.reduce((s, r) => s + r.remaining, 0), [filtered]);

  const selectedEntry = useMemo(
    () => enriched.find((r) => r.client.id === selectedId) ?? null,
    [enriched, selectedId],
  );

  const openClient = (cl: OfflineClient) => {
    setSelectedId(cl.id);
    setDetailTab("overview");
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
  };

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

    // Next payment across active contracts
    let nextDue: { dueDate: string; amount: number; contractId: string } | null = null;
    for (const c of activeContracts) {
      if (c.nextDueDate && c.nextDueAmount > 0) {
        if (!nextDue || c.nextDueDate < nextDue.dueDate) {
          nextDue = { dueDate: c.nextDueDate, amount: c.nextDueAmount, contractId: c.id };
        }
      }
    }
    const nextDelta = nextDue ? daysDeltaLabel(nextDue.dueDate, today) : null;

    // Payment discipline calculation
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
      onTimePct == null ? "новый" : onTimePct >= 90 ? "надёжный" : onTimePct >= 70 ? "средний" : "риск";
    const gradeTone =
      onTimePct == null ? "slate" : onTimePct >= 90 ? "green" : onTimePct >= 70 ? "amber" : "red";

    const firstPayableContract = activeContracts[0] ?? null;

    const detailMenuItems: SheetItem[] = [
      ...(canManage
        ? [
            {
              label: "Новый договор",
              icon: "+",
              onClick: () => openContractWithPrefill({ clientId: cl.id }),
            },
          ]
        : []),
      {
        label: "Позвонить",
        href: "tel:+" + phoneDigits,
        external: true,
        hint: selectedEntry.phoneFmt,
        icon: "✆",
      },
      {
        label: "Написать в WhatsApp",
        href: "https://wa.me/" + phoneDigits,
        external: true,
        icon: "💬",
      },
    ];

    const tabs: { id: DetailTab; label: string; count?: number; icon: React.ReactNode }[] = [
      {
        id: "overview",
        label: "Обзор",
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="12" r="9" />
            <path d="M14.5 9.5a2.5 2.5 0 0 0-5 0c0 2.5 5 2 5 4.5a2.5 2.5 0 0 1-5 0M12 6v12" />
          </svg>
        ),
      },
      {
        id: "contracts",
        label: "Договоры",
        count: contracts.length,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
            <path d="M14 2v6h6M8 13h8M8 17h5" />
          </svg>
        ),
      },
      {
        id: "payments",
        label: "Платежи",
        count: payments.length,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <path d="M2 10h20" />
          </svg>
        ),
      },
      {
        id: "work",
        label: "Работа",
        count: contacts.length > 0 ? contacts.length : undefined,
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.79 19.79 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.96.35 1.9.68 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.91.33 1.85.56 2.81.68A2 2 0 0 1 22 16.92Z" />
          </svg>
        ),
      },
      {
        id: "data",
        label: "Данные",
        icon: (
          <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.8">
            <circle cx="12" cy="8" r="4" />
            <path d="M4 20a8 8 0 0 1 16 0" />
          </svg>
        ),
      },
    ];

    return (
      <div className="space-y-4">
        {/* Compact banking header matching ClientDetailView.tsx */}
        <div className="flex items-start gap-2.5 sm:items-center sm:gap-3">
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            aria-label="К списку клиентов"
            className="-ml-1.5 flex size-10 shrink-0 items-center justify-center rounded-full text-slate-500 transition hover:bg-[#e6f3ec] hover:text-[#148f47] dark:text-emerald-200/70 dark:hover:bg-emerald-950/60"
          >
            <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 19l-7-7 7-7" />
            </svg>
          </button>
          <Avatar name={cl.fullName} tone={selectedEntry.blacklisted ? "red" : "default"} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <h1 className="truncate text-lg font-bold tracking-tight text-[#0d2118] dark:text-white sm:text-xl">
                {cl.fullName}
              </h1>
              {selectedEntry.blacklisted && (
                <span className="inline-flex shrink-0 items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 ring-1 ring-inset ring-rose-200 dark:bg-rose-950/60 dark:text-rose-300">
                  В ЧС
                </span>
              )}
            </div>
            <p className="truncate text-xs text-slate-500 dark:text-emerald-100/60 sm:text-sm">
              <a href={"tel:+" + phoneDigits} className="hover:text-[#148f47] dark:hover:text-emerald-300">
                {selectedEntry.phoneFmt}
              </a>
              {age != null ? ` · ${age} лет` : ""}
            </p>
            <p className="truncate text-xs text-slate-400 dark:text-emerald-100/45">
              клиент с {formatIsoDateRu(cl.createdAt)}
              {cl.managerName ? ` · ${cl.managerName}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {snapshot.canTakePayments && firstPayableContract && (
              <button
                type="button"
                onClick={() => startPaymentFor(firstPayableContract.id, nextDue?.amount ?? firstPayableContract.nextDueAmount)}
                aria-label="Принять оплату"
                className="flex size-10 items-center justify-center rounded-full bg-[#19b965] text-white shadow-sm transition hover:bg-[#149a53] active:scale-95"
              >
                <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.9">
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                  <path d="M6 12h.01M18 12h.01" />
                </svg>
              </button>
            )}
            <RowMenu
              label={"Действия: " + cl.fullName}
              title={cl.fullName}
              subtitle={selectedEntry.phoneFmt}
              items={detailMenuItems}
            />
          </div>
        </div>

        {/* Horizontal underline tabs */}
        <div className="-mx-4 overflow-x-auto border-b border-[#0f2d1e]/[0.08] px-4 sm:mx-0 sm:px-0 dark:border-emerald-400/12">
          <div className="flex min-w-max gap-1">
            {tabs.map((t) => {
              const active = detailTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setDetailTab(t.id)}
                  className={
                    "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold whitespace-nowrap transition " +
                    (active
                      ? "border-[#19b965] text-[#0d2118] dark:text-white"
                      : "border-transparent text-[#567164] hover:text-[#0d2118] dark:text-emerald-100/60 dark:hover:text-white")
                  }
                >
                  <span className={active ? "text-[#148f47] dark:text-emerald-400" : "opacity-75"}>{t.icon}</span>
                  <span>{t.label}</span>
                  {t.count != null && (
                    <span className="rounded-full bg-[#edf4f0] px-1.5 py-0.5 text-[11px] font-semibold text-[#567164] dark:bg-emerald-950/80 dark:text-emerald-200/75">
                      {t.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* TAB: OVERVIEW */}
        {detailTab === "overview" && (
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
        )}

        {/* TAB: CONTRACTS */}
        {detailTab === "contracts" && (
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
        )}

        {/* TAB: PAYMENTS */}
        {detailTab === "payments" && (
          <ListCard>
            {payments.length === 0 ? (
              <ListEmpty>Платежей пока нет</ListEmpty>
            ) : (
              <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {payments.map((p) => (
                  <div key={p.id} className="flex items-center justify-between gap-3 px-4 py-3">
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
                        {p.kind === "DOWN_PAYMENT" ? "первый взнос" : p.kind === "EARLY_PAYOFF" ? "досрочное" : "платёж"}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </ListCard>
        )}

        {/* TAB: WORK (CONTACT LOGS) */}
        {detailTab === "work" && (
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
        )}

        {/* TAB: DATA (EDIT FORM) */}
        {detailTab === "data" && (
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
        )}
      </div>
    );
  }

  // ==================== CLIENTS LIST VIEW (/clients) ====================
  return (
    <div className="space-y-4">
      <PageHeader
        title="Клиенты"
        subtitle={`${snapshot.clients.length} в списке`}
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

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <SearchBox value={query} onChange={setQuery} placeholder="Имя, телефон, адрес" />
          <FilterButton active={onlyLate} onClick={() => setOnlyLate((v) => !v)} label="Только с просрочкой" />
          <SortButton
            value={sort}
            onChange={setSort}
            options={[
              { value: "debt", label: "По остатку долга" },
              { value: "name", label: "По имени" },
              { value: "new", label: "Сначала новые" },
            ]}
          />
        </div>

        <PillRow>
          <Pill active={listTab === "all"} onClick={() => setListTab("all")} count={counts.all}>
            Все
          </Pill>
          <Pill active={listTab === "active"} onClick={() => setListTab("active")} count={counts.active}>
            Активные
          </Pill>
          <Pill active={listTab === "black"} onClick={() => setListTab("black")} count={counts.black}>
            Чёрный список
          </Pill>
          <PillSelect
            value={roleFilter}
            onChange={setRoleFilter}
            options={[
              { value: "all", label: "Все роли" },
              { value: "buyer", label: "Покупатели" },
              { value: "guarantor", label: "Поручители" },
            ]}
          />
        </PillRow>

        <ListCard>
          {filtered.length === 0 ? (
            <ListEmpty>Клиентов не найдено</ListEmpty>
          ) : (
            <div className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
              {filtered.map((r) => {
                const phoneDigits = r.client.phone.replace(/\D/g, "");
                const items: SheetItem[] = [
                  { label: "Открыть карточку", icon: "👤", onClick: () => openClient(r.client) },
                  ...(canManage
                    ? [{ label: "Новый договор", icon: "📄", onClick: () => openContractWithPrefill({ clientId: r.client.id }) }]
                    : []),
                  { label: "Позвонить", href: "tel:+" + phoneDigits, external: true, icon: "✆", hint: r.phoneFmt },
                  { label: "Написать в WhatsApp", href: "https://wa.me/" + phoneDigits, external: true, icon: "💬" },
                ];
                return (
                  <div key={r.client.id} className="flex items-center">
                    <button
                      type="button"
                      onClick={() => openClient(r.client)}
                      className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4 pr-1 text-left transition hover:bg-[#f4fbf7] dark:hover:bg-emerald-950/30"
                    >
                      <Avatar name={r.client.fullName} tone={r.blacklisted ? "red" : "default"} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">
                          {r.client.fullName}
                        </span>
                        <span className="muted mt-0.5 block truncate text-sm">
                          {r.phoneFmt} · {dealsWord(r.dealsCount)}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span
                          className={
                            "block text-[15px] font-semibold tabular-nums " +
                            (r.overdue > 0 ? "text-rose-600 dark:text-rose-400" : "text-[#0d2118] dark:text-white")
                          }
                        >
                          {rub(r.remaining)}
                        </span>
                        <span className="muted block text-xs">
                          {r.overdue > 0 ? "просрочка" : "долг"}
                        </span>
                      </span>
                    </button>
                    <RowMenu
                      label={"Действия: " + r.client.fullName}
                      title={r.client.fullName}
                      subtitle={r.phoneFmt}
                      items={items}
                    />
                  </div>
                );
              })}
            </div>
          )}
          <ListFooter
            left={
              <span className="flex items-center gap-3">
                <span>Всего: {filtered.length}</span>
                <button
                  type="button"
                  onClick={() => downloadCsv("clients")}
                  className="font-semibold text-[#148f47] hover:underline dark:text-emerald-300"
                >
                  Скачать CSV
                </button>
              </span>
            }
            right={<>Остаток: {rub(sumRemaining)}</>}
          />
        </ListCard>
      </div>
    </div>
  );
}
