"use client";
import { useEffect, useState } from "react";
import { SubmitButton } from "./SubmitButton";

interface LookupResult {
  found: boolean;
  publicId?: string;
  formattedId?: string;
  name?: string;
  city?: string | null;
  error?: string;
}

export function P2pBuyForm({
  action,
  initialSellerId = "",
  defaults,
}: {
  action: (fd: FormData) => Promise<void>;
  initialSellerId?: string;
  defaults: {
    fullName: string;
    city: string;
    passport: string;
    address: string;
    workplace: string;
    monthlyIncomeRub: string;
  };
}) {
  const [sellerInput, setSellerInput] = useState(initialSellerId);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    const digits = sellerInput.replace(/\D/g, "");
    if (digits.length !== 7) {
      setLookup(null);
      return;
    }
    let active = true;
    setChecking(true);
    fetch("/api/p2p/seller-lookup?id=" + encodeURIComponent(digits))
      .then((r) => r.json())
      .then((d: LookupResult) => {
        if (active) setLookup(d);
      })
      .catch(() => {
        if (active) setLookup({ found: false, error: "Ошибка проверки ID" });
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [sellerInput]);

  return (
    <form action={action} className="space-y-6">
      <div className="card sber-pastel-mint space-y-3">
        <div className="text-sm font-bold text-[#0d2118] dark:text-white">1. Продавец (7-значный ID)</div>
        <label className="block">
          <span className="label">Уникальный 7-значный ID продавца</span>
          <input
            name="sellerPublicId"
            required
            inputMode="numeric"
            placeholder="Например, 482-9103"
            value={sellerInput}
            onChange={(e) => setSellerInput(e.target.value)}
            className="input text-lg font-bold tracking-wider tabular-nums"
          />
        </label>
        {checking && <div className="muted text-xs">Проверяем ID продавца...</div>}
        {lookup && lookup.found && (
          <div className="rounded-2xl bg-emerald-100/80 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 dark:bg-emerald-900/50 dark:text-emerald-200">
            ✓ Продавец найден: {lookup.name}
            {lookup.city ? " · " + lookup.city : ""} (ID {lookup.formattedId})
          </div>
        )}
        {lookup && !lookup.found && (
          <div className="rounded-2xl bg-rose-100/80 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
            {lookup.error || "Продавец не найден"}
          </div>
        )}
      </div>

      <div className="card space-y-4">
        <div className="text-sm font-bold text-[#0d2118] dark:text-white">2. Товар и желаемые условия</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="label">Название товара</span>
            <input name="itemName" required placeholder="Например, iPhone 15 Pro 256 ГБ" className="input" />
          </label>
          <label className="block">
            <span className="label">Категория (необязательно)</span>
            <input name="itemCategory" placeholder="Смартфоны, авто, техника..." className="input" />
          </label>
          <label className="block">
            <span className="label">Цена товара, ₽</span>
            <input name="itemPrice" required inputMode="decimal" placeholder="85 000" className="input tabular-nums" />
          </label>
          <label className="block">
            <span className="label">Желаемый срок (число платежей)</span>
            <select name="desiredTermMonths" defaultValue="6" className="input">
              {[2, 3, 4, 5, 6, 9, 10, 12, 18, 24].map((m) => (
                <option key={m} value={m}>{m} платежей</option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Периодичность платежей</span>
            <select name="desiredIntervalDays" defaultValue="" className="input">
              <option value="">Раз в месяц</option>
              <option value="14">Раз в 2 недели</option>
              <option value="7">Раз в неделю</option>
            </select>
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Описание / состояние товара</span>
            <textarea name="itemDescription" rows={2} placeholder="Цвет, состояние, комплект..." className="input" />
          </label>
        </div>
      </div>

      <div className="card space-y-4">
        <div>
          <div className="text-sm font-bold text-[#0d2118] dark:text-white">3. Ваши данные для проверки компаниями</div>
          <p className="muted mt-0.5 text-xs">
            Данные увидят зарегистрированные компании рассрочки на бирже для проверки и одобрения заявки.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">ФИО полностью</span>
            <input name="buyerFullName" required defaultValue={defaults.fullName} className="input" />
          </label>
          <label className="block">
            <span className="label">Город</span>
            <input name="city" required defaultValue={defaults.city} placeholder="Махачкала" className="input" />
          </label>
          <label className="block">
            <span className="label">Паспорт (серия и номер)</span>
            <input name="buyerPassport" required defaultValue={defaults.passport} placeholder="8200 123456" className="input" />
          </label>
          <label className="block">
            <span className="label">Адрес проживания</span>
            <input name="buyerAddress" required defaultValue={defaults.address} placeholder="Улица, дом, кв." className="input" />
          </label>
          <label className="block">
            <span className="label">Место работы / род занятий</span>
            <input name="buyerWorkplace" defaultValue={defaults.workplace} placeholder="ИП / ООО / самозанятый" className="input" />
          </label>
          <label className="block">
            <span className="label">Ежемесячный доход, ₽</span>
            <input name="buyerMonthlyIncome" inputMode="decimal" defaultValue={defaults.monthlyIncomeRub} placeholder="80 000" className="input tabular-nums" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Поручитель (ФИО и телефон, если есть)</span>
            <input name="buyerGuarantor" placeholder="Необязательно" className="input" />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Комментарий для компаний</span>
            <textarea name="buyerComment" rows={2} placeholder="Удобное время для связи, детали..." className="input" />
          </label>
        </div>
      </div>

      <SubmitButton className="btn w-full py-3.5 text-sm" disabled={lookup !== null && !lookup.found}>
        Отправить заявку продавцу на подтверждение
      </SubmitButton>
    </form>
  );
}
