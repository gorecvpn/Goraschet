"use client";
import { useEffect, useMemo, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { calcContract, generateSchedule, pickTariff, parseRub, formatRub, formatBp, type MarkupPeriodT, type MarkupBaseT } from "@/lib/money";
import { parseDate, formatDate, addMonths, toISODate } from "@/lib/dates";
import { MonthsPicker } from "./MonthsPicker";
import { ClientPicker } from "./ClientPicker";

type Opt = { id: string; name: string };
export type TariffOpt = { id: string; name: string; minMonths: number; maxMonths: number; minDownBp: number; isDefault: boolean; active: boolean; markupBp: number; period: MarkupPeriodT; base: MarkupBaseT; allowOverride: boolean };
type ProductOpt = { id: string; name: string; price: number; purchasePrice: number };

export interface ContractFormProps {
  action?: (fd: FormData) => Promise<{ ok: true; redirect: string } | { ok: false; error: string }>;
  /**
   * Офлайн-режим: вместо серверного действия вызывается этот обработчик,
   * который ставит contract_create в офлайн-очередь. Возвращает id договора
   * (локальный) либо текст ошибки.
   */
  onOfflineSubmit?: (fd: FormData) => Promise<{ ok: true; contractId: string } | { ok: false; error: string }>;
  /** Офлайн: открыть общую форму «Новый клиент» (кнопка в шапке рисуется родителем). */
  offlineMode?: boolean;
  /** Офлайн: вызывается после успешного сохранения договора. */
  onOfflineDone?: (contractId: string) => void;
  clients: (Opt & { phone: string })[];
  clientId?: string;
  tariffs: TariffOpt[];
  cashboxes: Opt[];
  investors: Opt[];
  suppliers?: Opt[];
  stages?: Opt[];
  /** POOL — по умолчанию договор распределяется между инвесторами */
  investorMode?: string;
  managers: Opt[];
  products: ProductOpt[];
  finance: boolean;
  roundTo: number;
  today: string;
  blacklistWarning: boolean;
  prefill?: { productName?: string; price?: number; downPayment?: number; termMonths?: number; markupBp?: number; applicationId?: string; items?: string; purchasePrice?: number; guarantors?: { fullName: string; phone: string; relation?: string | null }[] };
}

const rub = (k: number) => (k ? (k / 100).toString() : "");

export function ContractForm(p: ContractFormProps) {
  const pre = p.prefill ?? {};
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [submitError, setSubmitError] = useState<string | null>(null);
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setSubmitError(null);
    const fd = new FormData(e.currentTarget);
    if (!String(fd.get("clientId") ?? "").trim()) {
      setSubmitError("Выберите клиента");
      return;
    }
    if (p.onOfflineSubmit) {
      const offlineSubmit = p.onOfflineSubmit;
      startTransition(async () => {
        try {
          const res = await offlineSubmit(fd);
          if (!res.ok) { setSubmitError(res.error); return; }
          p.onOfflineDone?.(res.contractId);
        } catch (err) {
          setSubmitError(err instanceof Error && err.message ? "Не удалось оформить договор: " + err.message : "Не удалось оформить договор.");
        }
      });
      return;
    }
    if (!p.action) { setSubmitError("Не удалось оформить договор."); return; }
    const action = p.action;
    startTransition(async () => {
      try {
        const res = await action(fd);
        if (!res.ok) { setSubmitError(res.error); return; }
        router.replace(res.redirect, { scroll: true });
      } catch (err) {
        setSubmitError(err instanceof Error && err.message ? "Не удалось оформить договор: " + err.message : "Не удалось оформить договор. Проверьте связь и попробуйте ещё раз.");
      }
    });
  }
  const [price, setPrice] = useState(rub(pre.price ?? 0));
  const [purchase, setPurchase] = useState(rub(pre.purchasePrice ?? 0));
  const [productName, setProductName] = useState(pre.productName ?? "");
  const [down, setDown] = useState(rub(pre.downPayment ?? 0));
  const [term, setTerm] = useState(pre.termMonths ?? 6);
  const [tariffSel, setTariffSel] = useState<string>(p.tariffs.some((t) => t.active) ? "auto" : "none");
  const [percent, setPercent] = useState(pre.markupBp != null ? String(pre.markupBp / 100) : "");
  const [base, setBase] = useState<MarkupBaseT>("REMAINDER");
  const [manual, setManual] = useState("");
  const [roundTo, setRoundTo] = useState(p.roundTo);
  const [mode, setMode] = useState<"LAST" | "EQUAL">("LAST");
  const [clientSel, setClientSel] = useState(p.clientId ?? "");
  useEffect(() => {
    if (p.clientId) setClientSel(p.clientId);
  }, [p.clientId]);
  const [start, setStart] = useState(p.today);
  const [first, setFirst] = useState(toISODate(addMonths(parseDate(p.today), 1)));

  const priceK = safe(() => parseRub(price), 0);
  const downK = safe(() => parseRub(down), 0);
  const tariff = useMemo(() => {
    if (tariffSel === "none") return null;
    if (tariffSel === "auto") return pickTariff(p.tariffs, term, priceK, downK);
    return p.tariffs.find((t) => t.id === tariffSel) ?? null;
  }, [tariffSel, term, priceK, downK, p.tariffs]);
  const locked = !!tariff && !tariff.allowOverride;
  const effPercent = tariff && (locked || percent === "") ? tariff.markupBp / 100 : parseFloat((percent || "0").replace(",", ".")) || 0;
  const effPeriod: MarkupPeriodT = "TERM";
  const effBase = tariff && (locked || percent === "") ? tariff.base : base;
  const manualK = !locked && manual !== "" ? safe(() => parseRub(manual), null) : null;

  const result = useMemo(() => {
    try {
      const calc = calcContract({ price: priceK, downPayment: downK, termMonths: term, markupBp: Math.round(effPercent * 100), period: effPeriod, base: effBase, markupOverride: manualK, roundTo, mode });
      const sched = generateSchedule(calc.financed, term, parseDate(first), roundTo).map((s, i) => ({ ...s, amount: calc.amounts[i] }));
      return { calc, sched, error: null as string | null };
    } catch (e) {
      return { calc: null, sched: [], error: (e as Error).message };
    }
  }, [priceK, downK, term, effPercent, effPeriod, effBase, manualK, roundTo, mode, first]);

  return (
    <form onSubmit={handleSubmit} className="grid gap-4 lg:grid-cols-5">
      <input type="hidden" name="tariffId" value={tariff?.id ?? ""} />
      <input type="hidden" name="markupPercent" value={String(effPercent)} />
      <input type="hidden" name="period" value={effPeriod} />
      <input type="hidden" name="base" value={effBase} />
      {pre.applicationId && <input type="hidden" name="applicationId" value={pre.applicationId} />}
      {pre.items && <input type="hidden" name="items" value={pre.items} />}
      <div className="space-y-4 lg:col-span-3">
        <section className="card space-y-3">
          <h2 className="font-semibold">Клиент и товар</h2>
          <ClientPicker clients={p.clients} value={clientSel} onChange={setClientSel} />
          {p.products.length > 0 && (
            <label className="block"><span className="label">Из каталога (необязательно)</span>
              <select className="input" defaultValue="" onChange={(e) => {
                const pr = p.products.find((x) => x.id === e.target.value);
                if (pr) { setProductName(pr.name); setPrice(rub(pr.price)); setPurchase(rub(pr.purchasePrice)); }
              }}>
                <option value="">— выбрать товар —</option>
                {p.products.map((x) => <option key={x.id} value={x.id}>{x.name} · {formatRub(x.price)}</option>)}
              </select>
            </label>
          )}
          <label className="block"><span className="label">Товар *</span><input name="productName" required value={productName} onChange={(e) => setProductName(e.target.value)} className="input" placeholder="Например: iPhone 15, 128 ГБ" /></label>
          <label className="block"><span className="label">Описание (модель, IMEI, комплектация)</span><textarea name="productDetails" rows={2} className="input" /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Цена товара, ₽ *</span><input name="price" inputMode="decimal" required value={price} onChange={(e) => setPrice(e.target.value)} className="input" /></label>
            {p.finance && <label className="block"><span className="label">Закупочная цена, ₽ (видите только вы)</span><input name="purchasePrice" inputMode="decimal" value={purchase} onChange={(e) => setPurchase(e.target.value)} className="input" /></label>}
          </div>
        </section>

        <section className="card space-y-3">
          <h2 className="font-semibold">Условия рассрочки</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block sm:max-w-xs"><span className="label">Первый взнос, ₽</span><input name="downPayment" inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} className="input" /></label>
          </div>
          <MonthsPicker name="termMonths" label="Срок, месяцев *" value={term} onChange={setTerm} />
          <label className="block"><span className="label">Тариф наценки</span>
            <select className="input" value={tariffSel} onChange={(e) => setTariffSel(e.target.value)}>
              <option value="auto">Подобрать автоматически{tariffSel === "auto" && tariff ? " — " + tariff.name : ""}</option>
              {p.tariffs.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name} ({formatBp(t.markupBp)} за срок, {t.minMonths}–{t.maxMonths} мес.)</option>)}
              <option value="none">Без тарифа — задать вручную</option>
            </select>
          </label>
          {tariffSel === "auto" && !tariff && p.tariffs.length > 0 && <p className="text-xs text-amber-600">Нет тарифа под этот срок и взнос — задайте наценку вручную.</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Наценка за весь срок, %</span><input inputMode="decimal" disabled={locked} value={tariff && percent === "" ? String(tariff.markupBp / 100) : percent} onChange={(e) => setPercent(e.target.value)} className="input disabled:opacity-60" /></label>
            <label className="block"><span className="label">Считать от</span>
              <select disabled={locked} value={effBase} onChange={(e) => { setBase(e.target.value as MarkupBaseT); if (percent === "" && tariff) setPercent(String(tariff.markupBp / 100)); }} className="input disabled:opacity-60">
                <option value="REMAINDER">остатка после взноса</option><option value="PRICE">цены товара</option>
              </select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">Или наценка суммой, ₽</span><input name="markupManual" inputMode="decimal" disabled={locked} value={manual} onChange={(e) => setManual(e.target.value)} className="input disabled:opacity-60" placeholder="авто" /></label>
            <label className="block"><span className="label">Округлить платёж</span>
              <select name="roundTo" value={roundTo} onChange={(e) => setRoundTo(parseInt(e.target.value, 10))} className="input">
                <option value={1}>без округления</option><option value={100}>до 1 ₽</option><option value={1000}>до 10 ₽</option><option value={10000}>до 100 ₽</option><option value={100000}>до 1 000 ₽</option>
              </select>
            </label>
            <label className="block"><span className="label">Остаток округления</span>
              <select name="mode" value={mode} onChange={(e) => setMode(e.target.value as "LAST" | "EQUAL")} className="input">
                <option value="LAST">в последний платёж</option><option value="EQUAL">ровные платежи</option>
              </select>
            </label>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block"><span className="label">Дата договора *</span><input name="startDate" type="date" required value={start} onChange={(e) => { setStart(e.target.value); try { setFirst(toISODate(addMonths(parseDate(e.target.value), 1))); } catch {} }} className="input" /></label>
            <label className="block"><span className="label">Первый платёж *</span><input name="firstDueDate" type="date" required value={first} onChange={(e) => setFirst(e.target.value)} className="input" /></label>
          </div>
          {downK > 0 && (
            <label className="block"><span className="label">Касса для первого взноса *</span>
              <select name="cashboxId" required className="input">{p.cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            </label>
          )}
        </section>

        <details className="card">
          <summary className="cursor-pointer font-semibold">Дополнительно: поручители, инвесторы, поставщик, стадия, перенос</summary>
          <div className="mt-3 space-y-3">
            {[1, 2].map((i) => {
              const g = pre.guarantors?.[i - 1];
              return (
                <div key={i} className="grid gap-2 sm:grid-cols-4">
                  <input name={"g" + i + "_name"} defaultValue={g?.fullName} placeholder={"Поручитель " + i + ": ФИО"} className="input sm:col-span-2" />
                  <input name={"g" + i + "_phone"} defaultValue={g?.phone} placeholder="Телефон" className="input" />
                  <input name={"g" + i + "_relation"} defaultValue={g?.relation ?? ""} placeholder="Кем приходится" className="input" />
                  <input name={"g" + i + "_passport"} placeholder="Паспорт (необязательно)" className="input sm:col-span-2" />
                </div>
              );
            })}
            {p.managers.length > 0 && (
              <label className="block"><span className="label">Менеджер</span>
                <select name="managerId" className="input" defaultValue=""><option value="">— по клиенту —</option>{p.managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              </label>
            )}
            {p.finance && p.investors.length > 0 && (
              <label className="block"><span className="label">Чьи деньги в товаре</span>
                <select name="investorId" className="input" defaultValue={p.investorMode === "POOL" ? "pool" : "own"}>
                  <option value="pool">Распределить между инвесторами — по свободному капиталу</option>
                  <option value="own">Собственные средства компании</option>
                  {p.investors.map((m) => <option key={m.id} value={m.id}>Только инвестор: {m.name}</option>)}
                </select>
              </label>
            )}
            {p.finance && (p.suppliers?.length ?? 0) > 0 && (
              <label className="block"><span className="label">Поставщик (если не списать закупку из кассы — запишется долг поставщику)</span>
                <select name="supplierId" className="input" defaultValue=""><option value="">—</option>{p.suppliers!.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              </label>
            )}
            {(p.stages?.length ?? 0) > 0 && (
              <label className="block"><span className="label">Стадия на доске</span>
                <select name="stageId" className="input" defaultValue=""><option value="">— без стадии —</option>{p.stages!.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select>
              </label>
            )}
            {p.finance && (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="purchaseFromCash" className="accent-brand-600" /> Списать закупку из кассы</label>
                <select name="purchaseCashboxId" className="input">{p.cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
              </div>
            )}
            <label className="block"><span className="label">Перенос из тетради: уже оплачено по графику, ₽</span><input name="migratedPaid" inputMode="decimal" className="input" placeholder="0" /></label>
            <label className="block"><span className="label">Заметки</span><textarea name="notes" rows={2} className="input" /></label>
          </div>
        </details>
      </div>

      <aside className="lg:col-span-2">
        <div className="card space-y-3 lg:sticky lg:top-6">
          <h2 className="font-semibold">Расчёт</h2>
          {result.error ? <p className="text-sm text-rose-600">{result.error}</p> : result.calc && (
            <>
              <div className="rounded-xl bg-brand-50 p-3 dark:bg-brand-900/30">
                <div className="muted text-xs">Платёж в месяц</div>
                <div key={result.calc.monthly} className="page-enter text-2xl font-semibold tabular-nums text-brand-800 dark:text-brand-200">{formatRub(result.calc.monthly)}</div>
                {result.calc.lastPayment !== result.calc.monthly && <div className="muted text-xs">последний — {formatRub(result.calc.lastPayment)}</div>}
              </div>
              <dl className="grid grid-cols-2 gap-2 text-sm">
                <dt className="muted">Наценка</dt><dd className="text-right tabular-nums">{formatRub(result.calc.markup)} <span className="muted text-xs">({formatBp(result.calc.markupOfPriceBp)})</span></dd>
                <dt className="muted">Сумма договора</dt><dd className="text-right font-medium tabular-nums">{formatRub(result.calc.total)}</dd>
                <dt className="muted">Первый взнос</dt><dd className="text-right tabular-nums">{formatRub(downK)}</dd>
                <dt className="muted">В рассрочку</dt><dd className="text-right tabular-nums">{formatRub(result.calc.financed)}</dd>
                {p.finance && parseRubSafe(purchase) > 0 && <><dt className="muted">Маржа</dt><dd className="text-right tabular-nums text-emerald-600">{formatRub(result.calc.total - parseRubSafe(purchase))}</dd></>}
              </dl>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-100 dark:border-slate-800">
                <table className="tbl">
                  <tbody>{result.sched.map((s) => <tr key={s.index}><td className="muted">{s.index}</td><td>{formatDate(s.dueDate)}</td><td className="text-right tabular-nums">{formatRub(s.amount)}</td></tr>)}</tbody>
                </table>
              </div>
              <p className="muted text-xs">Наценка фиксируется сейчас и не меняется: процентов и штрафов за просрочку нет.</p>
            </>
          )}
          {p.blacklistWarning && (
            <label className="flex items-start gap-2 rounded-xl bg-rose-50 p-3 text-sm text-rose-800 dark:bg-rose-950/40 dark:text-rose-200"><input type="checkbox" name="ackBlacklist" className="mt-1" /> Клиент в чёрном списке другой компании — понимаю риск</label>
          )}
          {submitError && (
            <div role="alert" className="flex items-center gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs text-white">!</span>
              <span>{submitError}</span>
            </div>
          )}
          <button type="submit" disabled={pending} className="btn w-full py-2.5">{pending ? "Оформляем…" : "Оформить договор"}</button>
        </div>
      </aside>
    </form>
  );
}

function safe<T>(f: () => T, d: T): T { try { return f(); } catch { return d; } }
function parseRubSafe(s: string) { return safe(() => parseRub(s), 0); }
