"use client";
import { useMemo, useState } from "react";
import { calcContract, generateSchedule, pickTariff, parseRub, formatRub, formatBp, validateInterval, type MarkupPeriodT, type MarkupBaseT } from "@/lib/money";
import { parseDate, formatDate, addMonths, addDays, toISODate } from "@/lib/dates";
import { SubmitButton } from "./SubmitButton";

type Opt = { id: string; name: string };
export type TariffOpt = { id: string; name: string; minMonths: number; maxMonths: number; minDownBp: number; isDefault: boolean; active: boolean; markupBp: number; period: MarkupPeriodT; base: MarkupBaseT; allowOverride: boolean };
type ProductOpt = { id: string; name: string; price: number; purchasePrice: number };

export interface ContractFormProps {
  action: (fd: FormData) => Promise<void>;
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
  prefill?: { intervalDays?: number; productName?: string; price?: number; downPayment?: number; termMonths?: number; markupBp?: number; applicationId?: string; items?: string; purchasePrice?: number; guarantors?: { fullName: string; phone: string; relation?: string | null }[] };
}

const rub = (k: number) => (k ? (k / 100).toString() : "");

export function ContractForm(p: ContractFormProps) {
  const pre = p.prefill ?? {};
  const [price, setPrice] = useState(rub(pre.price ?? 0));
  const [purchase, setPurchase] = useState(rub(pre.purchasePrice ?? 0));
  const [productName, setProductName] = useState(pre.productName ?? "");
  const [down, setDown] = useState(rub(pre.downPayment ?? 0));
  const [term, setTerm] = useState(pre.termMonths ?? 6);
  const [tariffSel, setTariffSel] = useState<string>(p.tariffs.some((t) => t.active) ? "auto" : "none");
  const [percent, setPercent] = useState(pre.markupBp != null ? String(pre.markupBp / 100) : "");
  const [period, setPeriod] = useState<MarkupPeriodT>("TERM");
  const [base, setBase] = useState<MarkupBaseT>("REMAINDER");
  const [manual, setManual] = useState("");
  const [roundTo, setRoundTo] = useState(p.roundTo);
  const [mode, setMode] = useState<"LAST" | "EQUAL">("LAST");
  const [start, setStart] = useState(p.today);
  const [first, setFirst] = useState(toISODate(pre.intervalDays ? addDays(parseDate(p.today), pre.intervalDays) : addMonths(parseDate(p.today), 1)));
  const [unit, setUnit] = useState<"MONTHS" | "DAYS">(pre.intervalDays ? "DAYS" : "MONTHS");
  const [interval, setInterval_] = useState(pre.intervalDays ?? 7);
  const intervalDays = unit === "DAYS" ? interval : null;

  const priceK = safe(() => parseRub(price), 0);
  const downK = safe(() => parseRub(down), 0);
  const tariff = useMemo(() => {
    if (tariffSel === "none") return null;
    if (tariffSel === "auto") return pickTariff(p.tariffs, term, priceK, downK);
    return p.tariffs.find((t) => t.id === tariffSel) ?? null;
  }, [tariffSel, term, priceK, downK, p.tariffs]);
  const locked = !!tariff && !tariff.allowOverride;
  const effPercent = tariff && (locked || percent === "") ? tariff.markupBp / 100 : parseFloat((percent || "0").replace(",", ".")) || 0;
  const effPeriod = tariff && (locked || percent === "") ? tariff.period : period;
  const effBase = tariff && (locked || percent === "") ? tariff.base : base;
  const manualK = !locked && manual !== "" ? safe(() => parseRub(manual), null) : null;

  const result = useMemo(() => {
    try {
      validateInterval(term, intervalDays);
      const calc = calcContract({ price: priceK, downPayment: downK, termMonths: term, markupBp: Math.round(effPercent * 100), period: effPeriod, base: effBase, markupOverride: manualK, roundTo, mode, intervalDays });
      const sched = generateSchedule(calc.financed, term, parseDate(first), roundTo, intervalDays).map((s, i) => ({ ...s, amount: calc.amounts[i] }));
      return { calc, sched, error: null as string | null };
    } catch (e) {
      return { calc: null, sched: [], error: (e as Error).message };
    }
  }, [priceK, downK, term, effPercent, effPeriod, effBase, manualK, roundTo, mode, first, intervalDays]);

  return (
    <form action={p.action} className="grid gap-4 lg:grid-cols-5">
      <input type="hidden" name="tariffId" value={tariff?.id ?? ""} />
      <input type="hidden" name="markupPercent" value={String(effPercent)} />
      <input type="hidden" name="period" value={effPeriod} />
      <input type="hidden" name="base" value={effBase} />
      {pre.applicationId && <input type="hidden" name="applicationId" value={pre.applicationId} />}
      {pre.items && <input type="hidden" name="items" value={pre.items} />}
      <div className="space-y-4 lg:col-span-3">
        <section className="card space-y-3">
          <h2 className="font-semibold">Клиент и товар</h2>
          {p.clientId ? <input type="hidden" name="clientId" value={p.clientId} /> : (
            <label className="block"><span className="label">Клиент *</span>
              <select name="clientId" required className="input" defaultValue="">
                <option value="" disabled>Выберите клиента</option>
                {p.clients.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.phone}</option>)}
              </select>
            </label>
          )}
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
            <label className="block"><span className="label">Первый взнос, ₽</span><input name="downPayment" inputMode="decimal" value={down} onChange={(e) => setDown(e.target.value)} className="input" /></label>
            <label className="block"><span className="label">{unit === "DAYS" ? "Сколько платежей *" : "Срок, месяцев *"}</span><input name="termMonths" type="number" min={1} max={unit === "DAYS" ? 365 : 120} required value={term} onChange={(e) => setTerm(parseInt(e.target.value || "1", 10))} className="input" /></label>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="termUnit" value={unit} />
            <div className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
              <button type="button" onClick={() => { setUnit("MONTHS"); try { setFirst(toISODate(addMonths(parseDate(start), 1))); } catch {} }} className={"rounded-lg px-2.5 py-1 text-xs " + (unit === "MONTHS" ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}>раз в месяц</button>
              <button type="button" onClick={() => { setUnit("DAYS"); try { setFirst(toISODate(addDays(parseDate(start), interval))); } catch {} }} className={"rounded-lg px-2.5 py-1 text-xs " + (unit === "DAYS" ? "bg-white shadow-sm dark:bg-slate-700" : "text-slate-500")}>свой шаг в днях</button>
            </div>
            {unit === "DAYS" && (
              <label className="flex items-center gap-1">каждые <input name="intervalDays" type="number" min={1} max={90} value={interval} onChange={(e) => { const v = parseInt(e.target.value || "1", 10); setInterval_(v); try { setFirst(toISODate(addDays(parseDate(start), v))); } catch {} }} className="input w-20" /> дн.
                {[7, 10, 14, 15].map((n) => <button key={n} type="button" onClick={() => { setInterval_(n); try { setFirst(toISODate(addDays(parseDate(start), n))); } catch {} }} className={"rounded-lg border px-2 py-0.5 text-xs " + (interval === n ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 dark:border-slate-700")}>{n}</button>)}
              </label>
            )}
          </div>
          {unit === "MONTHS" && <div className="flex flex-wrap gap-1.5">
            {[3, 4, 6, 8, 10, 12, 18, 24].map((n) => (
              <button key={n} type="button" onClick={() => setTerm(n)} className={"rounded-lg border px-2.5 py-1 text-xs transition active:scale-95 " + (term === n ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 dark:border-slate-700")}>{n} мес</button>
            ))}
          </div>}
          <label className="block"><span className="label">Тариф наценки</span>
            <select className="input" value={tariffSel} onChange={(e) => setTariffSel(e.target.value)}>
              <option value="auto">Подобрать автоматически{tariffSel === "auto" && tariff ? " — " + tariff.name : ""}</option>
              {p.tariffs.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name} ({formatBp(t.markupBp)} {t.period === "MONTH" ? "в мес." : "за срок"}, {t.minMonths}–{t.maxMonths} мес.)</option>)}
              <option value="none">Без тарифа — задать вручную</option>
            </select>
          </label>
          {tariffSel === "auto" && !tariff && p.tariffs.length > 0 && <p className="text-xs text-amber-600">Нет тарифа под этот срок и взнос — задайте наценку вручную.</p>}
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="block"><span className="label">Наценка, %</span><input inputMode="decimal" disabled={locked} value={tariff && percent === "" ? String(tariff.markupBp / 100) : percent} onChange={(e) => setPercent(e.target.value)} className="input disabled:opacity-60" /></label>
            <label className="block"><span className="label">Ставка</span>
              <select disabled={locked} value={effPeriod} onChange={(e) => { setPeriod(e.target.value as MarkupPeriodT); if (percent === "" && tariff) setPercent(String(tariff.markupBp / 100)); }} className="input disabled:opacity-60">
                <option value="TERM">за весь срок</option><option value="MONTH">в месяц</option>
              </select>
            </label>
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
            <label className="block"><span className="label">Дата договора *</span><input name="startDate" type="date" required value={start} onChange={(e) => { setStart(e.target.value); try { setFirst(toISODate(unit === "DAYS" ? addDays(parseDate(e.target.value), interval) : addMonths(parseDate(e.target.value), 1))); } catch {} }} className="input" /></label>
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
                <div className="muted text-xs">{intervalDays ? "Платёж раз в " + intervalDays + " дн." : "Платёж в месяц"}</div>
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
          <SubmitButton className="btn w-full py-2.5">Оформить договор</SubmitButton>
        </div>
      </aside>
    </form>
  );
}

function safe<T>(f: () => T, d: T): T { try { return f(); } catch { return d; } }
function parseRubSafe(s: string) { return safe(() => parseRub(s), 0); }
