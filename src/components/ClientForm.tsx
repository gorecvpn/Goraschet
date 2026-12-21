"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { Client, User } from "@prisma/client";
import { SubmitButton } from "./SubmitButton";
import { PassportScanButton } from "./PassportScanButton";
import { UnsavedChangesModal } from "./UnsavedChangesModal";
import type { ParsedRussianPassport } from "@/lib/passportOcr";
import {
  composeStructuredAddress,
  formatPassportNumber,
  formatPassportSeries,
  formatPhoneMaskRu,
  formatSpacedInt,
  isFormDirty,
  joinPassportSeriesNumber,
  splitPassportSeriesNumber,
  toFullRuPhone,
} from "@/lib/formHelpers";

interface AddressSuggestion {
  label: string;
  region: string;
  street: string;
  house: string;
}

function isoDateOnly(v: Date | string | null | undefined): string {
  if (!v) return "";
  return typeof v === "string" ? v.slice(0, 10) : v.toISOString().slice(0, 10);
}

function RuPhoneInput({
  name,
  value,
  onChange,
  required = false,
  placeholder = "(999) 123-45-67",
}: {
  name: string;
  value: string;
  onChange: (masked: string) => void;
  required?: boolean;
  placeholder?: string;
}) {
  const fullValue = toFullRuPhone(value);
  return (
    <div className="flex items-center overflow-hidden rounded-xl border border-[#0f2d1e]/[0.12] bg-white transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]">
      <input type="hidden" name={name} value={fullValue} />
      <span className="flex shrink-0 select-none items-center gap-1.5 border-r border-[#0f2d1e]/[0.08] bg-[#f6faf7] px-3 py-2.5 text-sm font-medium text-[#0d2118] dark:border-emerald-400/15 dark:bg-emerald-950/40 dark:text-emerald-100">
        <span aria-hidden="true">🇷🇺</span>
        <span>+7</span>
      </span>
      <input
        type="tel"
        inputMode="tel"
        required={required}
        value={value}
        onChange={(e) => onChange(formatPhoneMaskRu(e.target.value))}
        placeholder={placeholder}
        className="w-full min-w-0 bg-transparent px-3 py-2.5 text-sm text-[#0d2118] outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-emerald-100/35"
      />
      {value && (
        <button
          type="button"
          aria-label="Очистить номер"
          onClick={() => onChange("")}
          className="mr-2 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-emerald-900/50 dark:hover:text-emerald-200"
        >
          ×
        </button>
      )}
    </div>
  );
}

/**
 * Единая форма «Новый клиент» / редактирование клиента для онлайна и офлайна.
 * Онлайн: action — серверное действие (как раньше).
 * Офлайн: offlineMode + onOfflineSubmit — родитель ставит операцию client_create
 * в офлайн-очередь и обновляет локальный снимок.
 */
export function ClientForm({
  action,
  client,
  managers,
  next,
  submit = "Создать клиента",
  offlineMode = false,
  onOfflineSubmit,
  onCancel,
}: {
  action?: (fd: FormData) => Promise<void>;
  client?: Client | null;
  managers?: Pick<User, "id" | "name">[];
  next?: string;
  submit?: string;
  offlineMode?: boolean;
  onOfflineSubmit?: (fd: FormData) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
}) {
  const router = useRouter();
  const c = client;
  const offline = offlineMode && !!onOfflineSubmit;

  const initPassport = useMemo(() => splitPassportSeriesNumber(c?.passport), [c?.passport]);
  const [fullName, setFullName] = useState(c?.fullName ?? "");
  const [birthDate, setBirthDate] = useState(isoDateOnly(c?.birthDate));
  const [phone, setPhone] = useState(c?.phone ? formatPhoneMaskRu(c.phone) : "");
  const [phone2, setPhone2] = useState(c?.phone2 ? formatPhoneMaskRu(c.phone2) : "");
  const [email, setEmail] = useState(c?.email ?? "");

  const [passportSeries, setPassportSeries] = useState(initPassport.series);
  const [passportNumber, setPassportNumber] = useState(initPassport.number);
  const [passportIssued, setPassportIssued] = useState(c?.passportIssued ?? "");
  const [passportIssuedAt, setPassportIssuedAt] = useState(isoDateOnly(c?.passportIssuedAt));

  const [address, setAddress] = useState(c?.address ?? "");
  const [showAddrParts, setShowAddrParts] = useState(false);
  const [addrRegion, setAddrRegion] = useState("");
  const [addrStreet, setAddrStreet] = useState("");
  const [addrHouse, setAddrHouse] = useState("");
  const [addrFlat, setAddrFlat] = useState("");
  const [addrSuggestions, setAddrSuggestions] = useState<AddressSuggestion[]>([]);
  const [addrOpen, setAddrOpen] = useState(false);
  const [addrLoading, setAddrLoading] = useState(false);
  const skipSuggestRef = useRef(false);
  const addrWrapRef = useRef<HTMLDivElement | null>(null);

  const [workplace, setWorkplace] = useState(c?.workplace ?? "");
  const [monthlyIncome, setMonthlyIncome] = useState(
    c?.monthlyIncome ? formatSpacedInt(Math.round(c.monthlyIncome / 100)) : "",
  );

  const [telegramUsername, setTelegramUsername] = useState(c?.telegramUsername ?? "");
  const [whatsappPhone, setWhatsappPhone] = useState(
    c?.whatsappPhone ? formatPhoneMaskRu(c.whatsappPhone) : "",
  );
  const [telegramChatId, setTelegramChatId] = useState(c?.telegramChatId ?? "");
  const [showExtraTg, setShowExtraTg] = useState(Boolean(c?.telegramChatId));

  const [guarantor, setGuarantor] = useState(c?.guarantor ?? "");
  const [notes, setNotes] = useState(c?.notes ?? "");
  const [managerId, setManagerId] = useState(c?.managerId ?? "");

  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showUnsavedModal, setShowUnsavedModal] = useState(false);

  const initialSnapshotRef = useRef<string>("");
  const currentSnapshot = useMemo(
    () =>
      JSON.stringify({
        fullName,
        birthDate,
        phone,
        phone2,
        email,
        passportSeries,
        passportNumber,
        passportIssued,
        passportIssuedAt,
        address,
        workplace,
        monthlyIncome,
        telegramUsername,
        whatsappPhone,
        telegramChatId,
        guarantor,
        notes,
        managerId,
      }),
    [
      fullName,
      birthDate,
      phone,
      phone2,
      email,
      passportSeries,
      passportNumber,
      passportIssued,
      passportIssuedAt,
      address,
      workplace,
      monthlyIncome,
      telegramUsername,
      whatsappPhone,
      telegramChatId,
      guarantor,
      notes,
      managerId,
    ],
  );
  if (initialSnapshotRef.current === "") {
    initialSnapshotRef.current = currentSnapshot;
  }
  const dirty = isFormDirty(initialSnapshotRef.current, currentSnapshot);

  // Debounced address autocomplete (online only)
  useEffect(() => {
    if (offline || skipSuggestRef.current) {
      skipSuggestRef.current = false;
      return;
    }
    const q = address.trim();
    if (q.length < 3) {
      setAddrSuggestions([]);
      setAddrLoading(false);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setAddrLoading(true);
      try {
        const res = await fetch("/api/address/suggest?q=" + encodeURIComponent(q), {
          cache: "no-store",
        });
        if (!res.ok) {
          if (!cancelled) setAddrSuggestions([]);
          return;
        }
        const data = (await res.json()) as { suggestions?: AddressSuggestion[] };
        if (!cancelled) {
          setAddrSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
        }
      } catch {
        if (!cancelled) setAddrSuggestions([]);
      } finally {
        if (!cancelled) setAddrLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [address, offline]);

  // Close address dropdown on outside click
  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (addrWrapRef.current && !addrWrapRef.current.contains(e.target as Node)) {
        setAddrOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  function updateAddrPart(patch: Partial<{ region: string; street: string; house: string; flat: string }>) {
    const nextRegion = patch.region ?? addrRegion;
    const nextStreet = patch.street ?? addrStreet;
    const nextHouse = patch.house ?? addrHouse;
    const nextFlat = patch.flat ?? addrFlat;
    setAddrRegion(nextRegion);
    setAddrStreet(nextStreet);
    setAddrHouse(nextHouse);
    setAddrFlat(nextFlat);
    skipSuggestRef.current = true;
    setAddress(
      composeStructuredAddress({
        region: nextRegion,
        street: nextStreet,
        house: nextHouse,
        flat: nextFlat,
      }),
    );
  }

  function handlePassportParsed(parsed: ParsedRussianPassport): number {
    let filled = 0;
    if (parsed.fullName) {
      setFullName(parsed.fullName);
      filled++;
    }
    if (parsed.passport) {
      const split = splitPassportSeriesNumber(parsed.passport);
      if (split.series) setPassportSeries(split.series);
      if (split.number) setPassportNumber(split.number);
      filled++;
    }
    if (parsed.birthDate) {
      setBirthDate(parsed.birthDate);
      filled++;
    }
    if (parsed.address) {
      skipSuggestRef.current = true;
      setAddress(parsed.address);
      filled++;
    }
    return filled;
  }

  function handleCancelClick() {
    if (dirty) {
      setShowUnsavedModal(true);
      return;
    }
    if (onCancel) onCancel();
    else router.back();
  }

  async function handleOfflineSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!offline || pending) return;
    setError(null);
    const fd = new FormData(e.currentTarget);
    setPending(true);
    try {
      await onOfflineSubmit!(fd);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Не удалось сохранить клиента");
    } finally {
      setPending(false);
    }
  }

  const joinedPassport = joinPassportSeriesNumber(passportSeries, passportNumber);
  const sectionLabelCls =
    "text-xs font-semibold uppercase tracking-wider text-[#567164] dark:text-emerald-200/65";
  const fieldLabelCls = "mb-1 block text-xs font-medium text-[#3b5247] dark:text-emerald-100/80";
  const iconWrapCls =
    "flex items-center rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-3 transition focus-within:border-[#19b965] focus-within:ring-2 focus-within:ring-[#19b965]/20 dark:border-emerald-400/20 dark:bg-[#0d1f17]";
  const innerInputCls =
    "w-full min-w-0 bg-transparent py-2.5 text-sm text-[#0d2118] outline-none placeholder:text-slate-400 dark:text-white dark:placeholder:text-emerald-100/35";

  return (
    <>
      <form
        {...(offline ? { onSubmit: handleOfflineSubmit } : { action })}
        className="space-y-5"
      >
        {next && <input type="hidden" name="next" value={next} />}
        <input type="hidden" name="passport" value={joinedPassport} />

        {/* 1. Основные данные */}
        <section className="space-y-3">
          <h3 className={sectionLabelCls}>Основные данные</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className={fieldLabelCls}>ФИО *</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <circle cx="12" cy="8" r="4" />
                  <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" />
                </svg>
                <input
                  name="fullName"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Иванов Иван Иванович"
                  className={innerInputCls}
                />
              </div>
            </label>

            <label className="block">
              <span className={fieldLabelCls}>Дата рождения</span>
              <input
                name="birthDate"
                type="date"
                value={birthDate}
                onChange={(e) => setBirthDate(e.target.value)}
                className="input"
              />
            </label>

            <label className="block">
              <span className={fieldLabelCls}>Почта (необязательно)</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="m3 7 9 6 9-6" />
                </svg>
                <input
                  name="email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className={innerInputCls}
                />
              </div>
            </label>

            <div className="block">
              <span className={fieldLabelCls}>Телефон *</span>
              <RuPhoneInput name="phone" value={phone} onChange={setPhone} required />
            </div>

            <div className="block">
              <span className={fieldLabelCls}>Доп. телефон</span>
              <RuPhoneInput name="phone2" value={phone2} onChange={setPhone2} />
            </div>
          </div>
        </section>

        <hr className="border-[#0f2d1e]/[0.07] dark:border-emerald-400/15" />

        {/* 2. Паспортные данные */}
        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className={sectionLabelCls}>Паспортные данные</h3>
            <PassportScanButton offline={offline} compact onParsed={handlePassportParsed} />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={fieldLabelCls}>Серия паспорта</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="3" y="5" width="18" height="14" rx="2" />
                  <path d="M7 10h4M7 14h10" />
                </svg>
                <input
                  type="text"
                  inputMode="numeric"
                  value={passportSeries}
                  onChange={(e) => setPassportSeries(formatPassportSeries(e.target.value))}
                  placeholder="XX XX"
                  maxLength={5}
                  className={innerInputCls}
                />
              </div>
            </label>

            <label className="block">
              <span className={fieldLabelCls}>Номер паспорта</span>
              <div className={iconWrapCls}>
                <span className="mr-2 text-sm font-medium text-slate-400">#</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={passportNumber}
                  onChange={(e) => setPassportNumber(formatPassportNumber(e.target.value))}
                  placeholder="XXXXXX"
                  maxLength={6}
                  className={innerInputCls}
                />
              </div>
            </label>

            <label className="block sm:col-span-2">
              <span className={fieldLabelCls}>Кем выдан</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M3 21h18M5 21V7l7-4 7 4v14M9 21v-4h6v4" />
                </svg>
                <input
                  name="passportIssued"
                  value={passportIssued}
                  onChange={(e) => setPassportIssued(e.target.value)}
                  placeholder="МВД России, Отдел по Ленинскому р-ну"
                  className={innerInputCls}
                />
              </div>
            </label>

            <label className="block">
              <span className={fieldLabelCls}>Дата выдачи</span>
              <input
                name="passportIssuedAt"
                type="date"
                value={passportIssuedAt}
                onChange={(e) => setPassportIssuedAt(e.target.value)}
                className="input"
              />
            </label>
          </div>
        </section>

        <hr className="border-[#0f2d1e]/[0.07] dark:border-emerald-400/15" />

        {/* 3. Адрес */}
        <section className="space-y-2.5" ref={addrWrapRef}>
          <h3 className={sectionLabelCls}>Адрес</h3>
          <div className="relative">
            <label className="block">
              <span className={fieldLabelCls}>Быстрый поиск адреса</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-[#148f47] dark:text-emerald-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.9"
                >
                  <polygon points="3 11 22 2 13 21 11 13 3 11" />
                </svg>
                <input
                  name="address"
                  value={address}
                  onFocus={() => {
                    if (!offline) setAddrOpen(true);
                  }}
                  onChange={(e) => {
                    setAddress(e.target.value);
                    if (!offline) setAddrOpen(true);
                  }}
                  placeholder="Чеченская Республика, г. Грозный, ул. …"
                  autoComplete="off"
                  className={innerInputCls}
                />
                {addrLoading && (
                  <span className="ml-2 text-xs text-slate-400">…</span>
                )}
                {address && !addrLoading && (
                  <button
                    type="button"
                    aria-label="Очистить адрес"
                    onClick={() => {
                      setAddress("");
                      setAddrSuggestions([]);
                    }}
                    className="ml-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-emerald-900/50"
                  >
                    ×
                  </button>
                )}
              </div>
            </label>

            {!offline && addrOpen && addrSuggestions.length > 0 && (
              <ul
                role="listbox"
                className="absolute z-30 mt-1.5 max-h-60 w-full overflow-y-auto rounded-2xl border border-[#0f2d1e]/[0.1] bg-white p-1 shadow-[0_12px_32px_rgba(13,33,24,0.14)] dark:border-emerald-400/20 dark:bg-[#10241b]"
              >
                {addrSuggestions.map((s) => (
                  <li key={s.label}>
                    <button
                      type="button"
                      onClick={() => {
                        skipSuggestRef.current = true;
                        setAddress(s.label);
                        if (s.region) setAddrRegion(s.region);
                        if (s.street) setAddrStreet(s.street);
                        if (s.house) setAddrHouse(s.house);
                        setAddrOpen(false);
                      }}
                      className="flex w-full items-start gap-2 rounded-xl px-3 py-2 text-left text-sm text-[#0d2118] transition hover:bg-[#edf7f1] dark:text-emerald-50 dark:hover:bg-emerald-950/70"
                    >
                      <svg
                        viewBox="0 0 24 24"
                        className="mt-0.5 size-4 shrink-0 text-[#148f47] dark:text-emerald-400"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                      >
                        <path d="M12 21s7-5.7 7-11a7 7 0 1 0-14 0c0 5.3 7 11 7 11Z" />
                        <circle cx="12" cy="10" r="2.5" />
                      </svg>
                      <span className="line-clamp-2">{s.label}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <button
            type="button"
            onClick={() => setShowAddrParts((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-[#148f47] hover:underline dark:text-emerald-300"
          >
            <svg
              viewBox="0 0 24 24"
              className={"size-3.5 transition-transform " + (showAddrParts ? "rotate-180" : "")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
            >
              <path d="m6 9 6 6 6-6" />
            </svg>
            Указать адрес по полям
          </button>

          {showAddrParts && (
            <div className="grid gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f7faf8] p-3 sm:grid-cols-2 dark:border-emerald-400/15 dark:bg-emerald-950/25">
              <label className="block sm:col-span-2">
                <span className={fieldLabelCls}>Регион / город / село</span>
                <input
                  value={addrRegion}
                  onChange={(e) => updateAddrPart({ region: e.target.value })}
                  placeholder="Чеченская Республика, г. Грозный"
                  className="input"
                />
              </label>
              <label className="block sm:col-span-2">
                <span className={fieldLabelCls}>Улица</span>
                <input
                  value={addrStreet}
                  onChange={(e) => updateAddrPart({ street: e.target.value })}
                  placeholder="ул. Центральная"
                  className="input"
                />
              </label>
              <label className="block">
                <span className={fieldLabelCls}>Дом</span>
                <input
                  value={addrHouse}
                  onChange={(e) => updateAddrPart({ house: e.target.value })}
                  placeholder="12"
                  className="input"
                />
              </label>
              <label className="block">
                <span className={fieldLabelCls}>Квартира</span>
                <input
                  value={addrFlat}
                  onChange={(e) => updateAddrPart({ flat: e.target.value })}
                  placeholder="5"
                  className="input"
                />
              </label>
            </div>
          )}
        </section>

        <hr className="border-[#0f2d1e]/[0.07] dark:border-emerald-400/15" />

        {/* 4. Трудовая информация */}
        <section className="space-y-3">
          <h3 className={sectionLabelCls}>Трудовая информация</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={fieldLabelCls}>Место работы</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="2" y="7" width="20" height="14" rx="2" />
                  <path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2" />
                </svg>
                <input
                  name="workplace"
                  value={workplace}
                  onChange={(e) => setWorkplace(e.target.value)}
                  placeholder="ООО «Пример»"
                  className={innerInputCls}
                />
              </div>
            </label>

            <label className="block">
              <span className={fieldLabelCls}>Ежемес. доход (руб.)</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <rect x="2" y="6" width="20" height="12" rx="2" />
                  <circle cx="12" cy="12" r="2.5" />
                </svg>
                <input
                  name="monthlyIncome"
                  inputMode="numeric"
                  value={monthlyIncome}
                  onChange={(e) => setMonthlyIncome(formatSpacedInt(e.target.value))}
                  placeholder="50 000"
                  className={innerInputCls}
                />
                <span className="ml-2 text-sm font-medium text-slate-400">₽</span>
              </div>
            </label>
          </div>
        </section>

        <hr className="border-[#0f2d1e]/[0.07] dark:border-emerald-400/15" />

        {/* 5. Мессенджеры */}
        <section className="space-y-3">
          <h3 className={sectionLabelCls}>Мессенджеры</h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={fieldLabelCls}>Telegram</span>
              <div className={iconWrapCls}>
                <svg
                  viewBox="0 0 24 24"
                  className="mr-2 size-4 shrink-0 text-slate-400"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                >
                  <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
                </svg>
                <input
                  name="telegramUsername"
                  value={telegramUsername}
                  onChange={(e) => setTelegramUsername(e.target.value)}
                  placeholder="@username"
                  className={innerInputCls}
                />
              </div>
            </label>

            <div className="block">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#3b5247] dark:text-emerald-100/80">WhatsApp</span>
                {phone && phone !== whatsappPhone && (
                  <button
                    type="button"
                    onClick={() => setWhatsappPhone(phone)}
                    className="text-[11px] font-medium text-[#148f47] hover:underline dark:text-emerald-300"
                  >
                    Как телефон
                  </button>
                )}
              </div>
              <RuPhoneInput name="whatsappPhone" value={whatsappPhone} onChange={setWhatsappPhone} />
            </div>
          </div>

          <div>
            <button
              type="button"
              onClick={() => setShowExtraTg((v) => !v)}
              className="text-xs font-medium text-[#567164] hover:text-[#148f47] dark:text-emerald-200/60 dark:hover:text-emerald-300"
            >
              {showExtraTg ? "Скрыть Telegram Chat ID" : "+ Telegram Chat ID для автонапоминаний"}
            </button>
            {showExtraTg ? (
              <label className="mt-2 block">
                <span className={fieldLabelCls}>Telegram Chat ID</span>
                <input
                  name="telegramChatId"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  placeholder="Например, 123456789"
                  className="input"
                />
              </label>
            ) : (
              <input type="hidden" name="telegramChatId" value={telegramChatId} />
            )}
          </div>
        </section>

        <hr className="border-[#0f2d1e]/[0.07] dark:border-emerald-400/15" />

        {/* 6. Примечания и доп. поля */}
        <section className="space-y-3">
          <h3 className={sectionLabelCls}>Примечания</h3>
          <label className="block">
            <span className={fieldLabelCls}>Контакт родственника / поручителя</span>
            <input
              name="guarantor"
              value={guarantor}
              onChange={(e) => setGuarantor(e.target.value)}
              placeholder="ФИО и телефон родственника или поручителя"
              className="input"
            />
          </label>
          <label className="block">
            <span className={fieldLabelCls}>Заметки</span>
            <textarea
              name="notes"
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Введите заметки о клиенте…"
              className="input"
            />
          </label>
          {managers && managers.length > 0 && (
            <label className="block">
              <span className={fieldLabelCls}>Ответственный менеджер</span>
              <select
                name="managerId"
                value={managerId}
                onChange={(e) => setManagerId(e.target.value)}
                className="input"
              >
                <option value="">— не назначен —</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </section>

        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
          >
            {error}
          </div>
        )}

        <div className="space-y-2 pt-1">
          {offline ? (
            <button type="submit" disabled={pending} className="btn w-full py-3">
              {pending ? "Сохраняем…" : submit}
            </button>
          ) : (
            <SubmitButton className="btn w-full py-3">{submit}</SubmitButton>
          )}
          <button
            type="button"
            onClick={handleCancelClick}
            className="btn-sec w-full py-2.5"
          >
            Отмена
          </button>
        </div>
      </form>

      <UnsavedChangesModal
        open={showUnsavedModal}
        onCloseConfirm={() => {
          setShowUnsavedModal(false);
          if (onCancel) onCancel();
          else router.back();
        }}
        onStay={() => setShowUnsavedModal(false)}
      />
    </>
  );
}
