"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { SearchBox } from "@/components/lists/ListKit";
import {
  addOneMonthIso,
  createOfflineContractCreateOp,
  type OfflineContract,
} from "@/lib/offlineSyncPure";
import {
  calcContract,
  formatRub,
  parsePercentBp,
  parseRub,
  type MarkupBaseT,
  type MarkupPeriodT,
} from "@/lib/money";
import {
  CONTACT_TYPE_LABELS,
  formatIsoDateRu,
  todayLocalIso,
  type OfflineContractPrefill,
  type OfflineViewCtx,
} from "./offlineHelpers";

export function OfflineContractsTab({
  ctx,
  prefill,
  onPrefillConsumed,
}: {
  ctx: OfflineViewCtx;
  prefill: OfflineContractPrefill | null;
  onPrefillConsumed: () => void;
}) {
  const { snapshot, enqueueOp, showNotice, startPaymentFor, printContract } = ctx;
  const canManage = snapshot.permissions?.canManageContracts ?? true;
  const canFinance = snapshot.permissions?.canSeeFinance ?? false;
  const isOwner = snapshot.permissions?.isOwner ?? false;
  const prefix = snapshot.org?.contractPrefix ?? "Д-";
  const roundTo = snapshot.org?.roundTo ?? 100;

  const [q, setQ] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "ACTIVE" | "OVERDUE" | "CLOSED">("ALL");
  const [showForm, setShowForm] = useState(false);
  const [detail, setDetail] = useState<OfflineContract | null>(null);

  // Full ContractForm.tsx field parity
  const [clientId, setClientId] = useState("");
  const [productId, setProductId] = useState("");
  const [productName, setProductName] = useState("");
  const [productDetails, setProductDetails] = useState("");
  const [priceStr, setPriceStr] = useState("");
  const [purchasePriceStr, setPurchasePriceStr] = useState("");
  const [downStr, setDownStr] = useState("0");
  const [monthsStr, setMonthsStr] = useState("6");
  const [markupStr, setMarkupStr] = useState(String((snapshot.org?.defaultMarkupBp ?? 1500) / 100));
  const [markupBase, setMarkupBase] = useState<MarkupBaseT>("REMAINDER");
  const [markupPeriod, setMarkupPeriod] = useState<MarkupPeriodT>("TERM");
  const [tariffId, setTariffId] = useState("");
  const [startDate, setStartDate] = useState(todayLocalIso());
  const [firstDueDate, setFirstDueDate] = useState(addOneMonthIso(todayLocalIso()));
  const [cashboxId, setCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [managerId, setManagerId] = useState("");
  const [investorId, setInvestorId] = useState("");
  const [supplierId, setSupplierId] = useState("");
  const [purchaseFromCash, setPurchaseFromCash] = useState(false);
  const [purchaseCashboxId, setPurchaseCashboxId] = useState(snapshot.cashboxes[0]?.id ?? "");
  const [migratedPaidStr, setMigratedPaidStr] = useState("");
  const [note, setNote] = useState("");

  useEffect(() => {
    if (!prefill) return;
    if (prefill.price !== undefined) setPriceStr(prefill.price);
    if (prefill.down !== undefined) setDownStr(prefill.down);
    if (prefill.months !== undefined) setMonthsStr(prefill.months);
    if (prefill.markup !== undefined) setMarkupStr(prefill.markup);
    if (prefill.markupBase) setMarkupBase(prefill.markupBase);
    if (prefill.markupPeriod) setMarkupPeriod(prefill.markupPeriod);
    setShowForm(true);
    onPrefillConsumed();
  }, [prefill, onPrefillConsumed]);

  function onSelectProduct(pid: string) {
    setProductId(pid);
    const prod = (snapshot.products ?? []).find((p) => p.id === pid);
    if (prod) {
      setProductName(prod.name);
      setPriceStr(String(prod.price / 100));
      if (prod.purchasePrice) setPurchasePriceStr(String(prod.purchasePrice / 100));
      if (prod.description) setProductDetails(prod.description);
    }
  }

  function onSelectTariff(tid: string) {
    setTariffId(tid);
    const t = (snapshot.tariffs ?? []).find((x) => x.id === tid);
    if (t) {
      setMarkupStr(String(t.markupBp / 100));
      setMarkupBase(t.base);
      setMarkupPeriod(t.period);
    }
  }

  const preview = useMemo(() => {
    const price = parseRub(priceStr);
    const down = parseRub(downStr);
    const months = Number(monthsStr);
    const bp = parsePercentBp(markupStr);
    if (!price || price <= 0 || !months || months < 1 || down >= price) return null;
    return calcContract({
      price,
      downPayment: Math.max(0, down),
      termMonths: months,
      markupBp: Math.max(0, bp),
      period: markupPeriod,
      base: markupBase,
      roundTo,
    });
  }, [priceStr, downStr, monthsStr, markupStr, markupBase, markupPeriod, roundTo]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return snapshot.contracts.filter((c) => {
      if (statusFilter === "ACTIVE" && c.status !== "ACTIVE") return false;
      if (statusFilter === "OVERDUE" && !c.isOverdue) return false;
      if (statusFilter === "CLOSED" && c.status !== "CLOSED") return false;
      if (!s) return true;
      return (
        c.clientName.toLowerCase().includes(s) ||
        c.clientPhone.toLowerCase().includes(s) ||
        c.productName.toLowerCase().includes(s) ||
        String(c.number).includes(s)
      );
    });
  }, [snapshot.contracts, q, statusFilter]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    try {
      const price = parseRub(priceStr);
      const downPayment = parseRub(downStr);
      const purchasePrice = canFinance && purchasePriceStr.trim() ? parseRub(purchasePriceStr) : 0;
      const migratedPaid = migratedPaidStr.trim() ? parseRub(migratedPaidStr) : 0;
      const months = Number(monthsStr);
      const markupBp = parsePercentBp(markupStr);
      const client = snapshot.clients.find((c) => c.id === clientId);
      const box = snapshot.cashboxes.find((b) => b.id === cashboxId);

      const op = createOfflineContractCreateOp({
        clientId,
        clientName: client?.fullName,
        productId: productId || undefined,
        productName,
        productDetails: productDetails || undefined,
        price,
        purchasePrice,
        downPayment,
        markupBp,
        months,
        markupBase,
        markupPeriod,
        tariffId: tariffId || undefined,
        startDate,
        firstDueDate,
        cashboxId: downPayment > 0 ? cashboxId : undefined,
        cashboxName: box?.name,
        managerId: managerId || undefined,
        investorId: isOwner ? investorId || undefined : undefined,
        supplierId: canFinance ? supplierId || undefined : undefined,
        purchaseFromCash: canFinance ? purchaseFromCash : false,
        purchaseCashboxId: canFinance && purchaseFromCash ? purchaseCashboxId : undefined,
        migratedPaid,
        note: note || undefined,
      });
      const ok = await enqueueOp(op, `Договор «${productName.trim()}» оформлен`);
      if (ok) {
        setShowForm(false);
        setProductId("");
        setProductName("");
        setProductDetails("");
        setPriceStr("");
        setPurchasePriceStr("");
        setDownStr("0");
        setNote("");
      }
    } catch (err) {
      showNotice("err", err instanceof Error ? err.message : "Ошибка оформления договора");
    }
  }

  const detailPayments = useMemo(() => {
    if (!detail) return [];
    return (snapshot.recentPayments ?? []).filter((p) => p.contractId === detail.id);
  }, [detail, snapshot.recentPayments]);

  const detailContacts = useMemo(() => {
    if (!detail) return [];
    return (snapshot.contacts ?? []).filter((c) => c.contractId === detail.id);
  }, [detail, snapshot.contacts]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold text-slate-900 dark:text-emerald-50">
            Договоры ({snapshot.contracts.length})
          </h1>
          <p className="text-xs text-slate-500">Оформление, график платежей, печать PDF</p>
        </div>
        {canManage && (
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            className="btn px-3.5 py-2 text-xs"
          >
            {showForm ? "Скрыть форму" : "+ Новый договор"}
          </button>
        )}
      </div>

      {showForm && (
        <form onSubmit={onSubmit} className="card grid gap-3 p-4 sm:grid-cols-2">
          <div className="sm:col-span-2 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-emerald-50">Новый договор</h2>
            <button type="button" onClick={() => setShowForm(false)} className="text-xs text-slate-500">Отмена</button>
          </div>

          <label className="block sm:col-span-2">
            <span className="label">Клиент *</span>
            <select required value={clientId} onChange={(e) => setClientId(e.target.value)} className="input">
              <option value="">Выберите клиента...</option>
              {snapshot.clients.map((c) => (
                <option key={c.id} value={c.id}>{c.fullName} ({c.phone})</option>
              ))}
            </select>
          </label>

          {(snapshot.products?.length ?? 0) > 0 && (
            <label className="block sm:col-span-2">
              <span className="label">Выбрать товар со склада (необязательно)</span>
              <select value={productId} onChange={(e) => onSelectProduct(e.target.value)} className="input">
                <option value="">— ввести вручную —</option>
                {snapshot.products!.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} — {formatRub(p.price)} {p.stock !== null ? `(ост. ${p.stock})` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block sm:col-span-2">
            <span className="label">Наименование товара *</span>
            <input required value={productName} onChange={(e) => setProductName(e.target.value)} className="input" placeholder="Например, iPhone 16 Pro 256GB" />
          </label>

          <label className="block sm:col-span-2">
            <span className="label">Детали товара (IMEI, серийный номер, комплектация)</span>
            <input value={productDetails} onChange={(e) => setProductDetails(e.target.value)} className="input" />
          </label>

          <label className="block">
            <span className="label">Цена продажи, ₽ *</span>
            <input required inputMode="decimal" value={priceStr} onChange={(e) => setPriceStr(e.target.value)} className="input" placeholder="50000" />
          </label>

          {canFinance && (
            <label className="block">
              <span className="label">Закупочная цена, ₽</span>
              <input inputMode="decimal" value={purchasePriceStr} onChange={(e) => setPurchasePriceStr(e.target.value)} className="input" placeholder="0" />
            </label>
          )}

          <label className="block">
            <span className="label">Первый взнос, ₽</span>
            <input inputMode="decimal" value={downStr} onChange={(e) => setDownStr(e.target.value)} className="input" placeholder="0" />
          </label>

          <label className="block">
            <span className="label">Срок, мес. *</span>
            <input required type="number" min={1} max={120} value={monthsStr} onChange={(e) => setMonthsStr(e.target.value)} className="input" />
          </label>

          {(snapshot.tariffs?.length ?? 0) > 0 && (
            <label className="block sm:col-span-2">
              <span className="label">Тариф</span>
              <select value={tariffId} onChange={(e) => onSelectTariff(e.target.value)} className="input">
                <option value="">— произвольная наценка —</option>
                {snapshot.tariffs!.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.markupBp / 100}% · {t.minMonths}–{t.maxMonths} мес.)
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="block">
            <span className="label">Наценка, %</span>
            <input inputMode="decimal" value={markupStr} onChange={(e) => setMarkupStr(e.target.value)} className="input" />
          </label>

          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="label">База наценки</span>
              <select value={markupBase} onChange={(e) => setMarkupBase(e.target.value as MarkupBaseT)} className="input">
                <option value="REMAINDER">от остатка</option>
                <option value="PRICE">от цены</option>
              </select>
            </label>
            <label className="block">
              <span className="label">Период</span>
              <select value={markupPeriod} onChange={(e) => setMarkupPeriod(e.target.value as MarkupPeriodT)} className="input">
                <option value="TERM">за весь срок</option>
                <option value="MONTH">в месяц</option>
              </select>
            </label>
          </div>

          <label className="block">
            <span className="label">Дата договора</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value) setFirstDueDate(addOneMonthIso(e.target.value));
              }}
              className="input"
            />
          </label>

          <label className="block">
            <span className="label">Дата первого платежа</span>
            <input type="date" value={firstDueDate} onChange={(e) => setFirstDueDate(e.target.value)} className="input" />
          </label>

          <label className="block">
            <span className="label">Касса первого взноса</span>
            <select value={cashboxId} onChange={(e) => setCashboxId(e.target.value)} className="input">
              {snapshot.cashboxes.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </label>

          {(snapshot.staff?.length ?? 0) > 0 && (
            <label className="block">
              <span className="label">Менеджер</span>
              <select value={managerId} onChange={(e) => setManagerId(e.target.value)} className="input">
                <option value="">— текущий —</option>
                {snapshot.staff!.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          )}

          {isOwner && (snapshot.investors?.length ?? 0) > 0 && (
            <label className="block">
              <span className="label">Инвестор</span>
              <select value={investorId} onChange={(e) => setInvestorId(e.target.value)} className="input">
                <option value="">— собственный капитал —</option>
                {snapshot.investors!.map((i) => (
                  <option key={i.id} value={i.id}>{i.name} ({i.profitShareBp / 100}%)</option>
                ))}
              </select>
            </label>
          )}

          {canFinance && (snapshot.suppliers?.length ?? 0) > 0 && (
            <label className="block">
              <span className="label">Поставщик</span>
              <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="input">
                <option value="">— не указан —</option>
                {snapshot.suppliers!.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
          )}

          {canFinance && (
            <div className="sm:col-span-2 grid gap-2 sm:grid-cols-2 items-center">
              <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-emerald-100">
                <input
                  type="checkbox"
                  checked={purchaseFromCash}
                  onChange={(e) => setPurchaseFromCash(e.target.checked)}
                  className="accent-emerald-600"
                />
                Списать закупку из кассы
              </label>
              {purchaseFromCash && (
                <select value={purchaseCashboxId} onChange={(e) => setPurchaseCashboxId(e.target.value)} className="input">
                  {snapshot.cashboxes.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              )}
            </div>
          )}

          <label className="block">
            <span className="label">Перенос из тетради: уже оплачено, ₽</span>
            <input inputMode="decimal" value={migratedPaidStr} onChange={(e) => setMigratedPaidStr(e.target.value)} className="input" placeholder="0" />
          </label>

          <label className="block sm:col-span-2">
            <span className="label">Примечание</span>
            <textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>

          {preview && (
            <div className="sm:col-span-2 grid grid-cols-3 gap-2 rounded-2xl bg-emerald-50/80 p-3 text-center dark:bg-emerald-950/40">
              <div>
                <div className="text-[11px] text-slate-500">В месяц</div>
                <div className="text-sm font-bold text-emerald-700 dark:text-emerald-300">{formatRub(preview.monthly)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Наценка</div>
                <div className="text-sm font-bold text-slate-900 dark:text-emerald-50">{formatRub(preview.markup)}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500">Итого</div>
                <div className="text-sm font-bold text-slate-900 dark:text-emerald-50">{formatRub(preview.total)}</div>
              </div>
            </div>
          )}

          <div className="sm:col-span-2 flex gap-2">
            <button type="submit" className="btn px-4 py-2 text-sm">Оформить договор</button>
            <button type="button" onClick={() => setShowForm(false)} className="btn-sec px-4 py-2 text-sm">Отмена</button>
          </div>
        </form>
      )}

      {/* Full Contract Detail Panel */}
      {detail && (
        <div className="card space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-emerald-50">
                Договор {prefix}{detail.number} · {detail.productName}
              </h2>
              <div className="text-xs text-slate-500">
                {detail.clientName} ({detail.clientPhone}) · от {formatIsoDateRu(detail.startDate)}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {detail.status === "ACTIVE" && snapshot.canTakePayments && (
                <button type="button" onClick={() => startPaymentFor(detail.id, detail.overdueAmount || detail.nextDueAmount)} className="btn px-3 py-1.5 text-xs">
                  Принять оплату
                </button>
              )}
              <button type="button" onClick={() => printContract(detail)} className="btn-sec px-3 py-1.5 text-xs">
                Печать / PDF
              </button>
              <button type="button" onClick={() => setDetail(null)} className="btn-sec px-2.5 py-1.5 text-xs">
                Закрыть
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
            <div className="rounded-xl bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
              <div className="text-slate-500">Итого</div>
              <div className="font-bold">{formatRub(detail.totalAmount)}</div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
              <div className="text-slate-500">Оплачено</div>
              <div className="font-bold text-emerald-700 dark:text-emerald-300">{formatRub(detail.paidAmount)}</div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
              <div className="text-slate-500">Остаток</div>
              <div className="font-bold">{formatRub(detail.remainingAmount)}</div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 p-2.5 dark:bg-emerald-950/30">
              <div className="text-slate-500">Ежемесячно</div>
              <div className="font-bold">{formatRub(detail.monthlyPayment)}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 text-xs text-slate-600 dark:text-emerald-100/70">
            {detail.price !== undefined && <span>Цена: {formatRub(detail.price)}</span>}
            {detail.downPayment !== undefined && <span>Взнос: {formatRub(detail.downPayment)}</span>}
            {detail.markupBp !== undefined && <span>Наценка: {detail.markupBp / 100}%</span>}
            {detail.months !== undefined && <span>Срок: {detail.months} мес.</span>}
            {detail.investorName && <span>Инвестор: {detail.investorName}</span>}
            {detail.supplierName && <span>Поставщик: {detail.supplierName}</span>}
            {detail.managerName && <span>Менеджер: {detail.managerName}</span>}
            {detail.note && <span>Заметка: {detail.note}</span>}
          </div>

          {(detail.schedule?.length ?? 0) > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700 dark:text-emerald-100">График платежей</div>
              <div className="max-h-56 overflow-auto rounded-xl border border-emerald-100 dark:border-emerald-900/50">
                <table className="w-full text-left text-xs">
                  <thead className="bg-emerald-50/80 text-slate-500 dark:bg-emerald-950/50">
                    <tr>
                      <th className="px-2.5 py-1.5">#</th>
                      <th className="px-2.5 py-1.5">Дата</th>
                      <th className="px-2.5 py-1.5">Сумма</th>
                      <th className="px-2.5 py-1.5">Оплачено</th>
                      <th className="px-2.5 py-1.5">Статус</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100/60 dark:divide-emerald-900/40">
                    {detail.schedule!.map((s, idx) => {
                      const full = s.paidAmount >= s.amount;
                      const part = s.paidAmount > 0 && !full;
                      return (
                        <tr key={idx}>
                          <td className="px-2.5 py-1.5 text-slate-400">{idx + 1}</td>
                          <td className="px-2.5 py-1.5">{formatIsoDateRu(s.dueDate)}</td>
                          <td className="px-2.5 py-1.5 font-medium">{formatRub(s.amount)}</td>
                          <td className="px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">{formatRub(s.paidAmount)}</td>
                          <td className="px-2.5 py-1.5">
                            {full ? (
                              <span className="text-emerald-600">Оплачен</span>
                            ) : part ? (
                              <span className="text-amber-600">Частично</span>
                            ) : (
                              <span className="text-slate-400">Ожидает</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {detailPayments.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700 dark:text-emerald-100">
                История оплат ({detailPayments.length})
              </div>
              <div className="space-y-1">
                {detailPayments.map((p) => (
                  <div key={p.id} className="flex justify-between text-xs text-slate-600 dark:text-emerald-100/80">
                    <span>{formatIsoDateRu(p.date)} · {p.cashboxName ?? "Касса"} {p.note ? `· ${p.note}` : ""}</span>
                    <span className="font-semibold text-emerald-700 dark:text-emerald-300">{formatRub(p.amount)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {detailContacts.length > 0 && (
            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700 dark:text-emerald-100">
                Контакты и обещания ({detailContacts.length})
              </div>
              <div className="space-y-1">
                {detailContacts.map((cnt) => (
                  <div key={cnt.id} className="text-xs text-slate-600 dark:text-emerald-100/80">
                    <span className="font-medium">{CONTACT_TYPE_LABELS[cnt.type] ?? cnt.type}</span> · {formatIsoDateRu(cnt.createdAt)}
                    {cnt.text ? ` — ${cnt.text}` : ""}
                    {cnt.promiseDate ? ` (обещание до ${formatIsoDateRu(cnt.promiseDate)})` : ""}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ["ALL", "Все"],
            ["ACTIVE", "Активные"],
            ["OVERDUE", "Просрочка"],
            ["CLOSED", "Закрытые"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setStatusFilter(id)}
            className={
              statusFilter === id
                ? "rounded-full bg-emerald-600 px-3 py-1 text-xs font-medium text-white"
                : "rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs text-slate-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
            }
          >
            {label}
          </button>
        ))}
      </div>

      <SearchBox value={q} onChange={setQ} placeholder="Поиск договора по номеру, ФИО, телефону, товару..." />

      <div className="card divide-y divide-emerald-100/70 dark:divide-emerald-900/40">
        {filtered.length === 0 ? (
          <p className="p-6 text-center text-sm text-slate-500">Договоры не найдены</p>
        ) : (
          filtered.slice(0, 150).map((c) => (
            <div
              key={c.id}
              onClick={() => setDetail(c)}
              className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3 transition hover:bg-emerald-50/50 dark:hover:bg-emerald-950/30"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-slate-900 dark:text-emerald-50">
                    {prefix}{c.number} · {c.clientName}
                  </span>
                  {c.isOverdue && (
                    <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-medium text-rose-700">
                      {c.daysOverdue} дн.
                    </span>
                  )}
                  {c.status === "CLOSED" && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-medium text-emerald-700">
                      Закрыт
                    </span>
                  )}
                </div>
                <div className="truncate text-xs text-slate-500">
                  {c.productName} · Остаток: {formatRub(c.remainingAmount)}
                  {c.nextDueDate ? ` · След.: ${formatIsoDateRu(c.nextDueDate)}` : ""}
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right">
                  <div className="text-sm font-bold text-slate-900 dark:text-emerald-50">
                    {formatRub(c.monthlyPayment)}
                  </div>
                  <div className="text-[10px] text-slate-400">в месяц</div>
                </div>
                {c.status === "ACTIVE" && snapshot.canTakePayments && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      startPaymentFor(c.id, c.overdueAmount || c.nextDueAmount);
                    }}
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
