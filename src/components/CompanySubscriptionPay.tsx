"use client";
import { useMemo, useState } from "react";
import { Badge, Empty } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";

export type PlanOption = {
  code: string;
  name: string;
  description: string | null;
  priceMonthlyRub: number;
  priceYearlyRub: number;
  maxContractsLabel: string;
  maxUsersLabel: string;
  maxDealsLabel: string;
};

export type CompanyInvoiceItem = {
  id: string;
  number: string;
  planCode: string;
  planName: string;
  periodMonths: number;
  amountRub: number;
  status: string;
  statusLabel: string;
  paymentMethod: string | null;
  comment: string | null;
  createdAtText: string;
  dueAtText: string | null;
  paidAtText: string | null;
};

const PERIOD_OPTIONS = [
  { months: 1, label: "1 месяц" },
  { months: 3, label: "3 месяца" },
  { months: 6, label: "6 месяцев" },
  { months: 12, label: "12 месяцев" },
] as const;

const PAYMENT_METHODS = [
  "Безналичный по счёту",
  "Перевод (СБП / на карту)",
  "Карта",
] as const;

export function CompanySubscriptionPay({
  currentPlanCode,
  plans,
  invoices,
  requestInvoiceAction,
  cancelInvoiceAction,
}: {
  currentPlanCode: string;
  plans: PlanOption[];
  invoices: CompanyInvoiceItem[];
  requestInvoiceAction: (fd: FormData) => Promise<void>;
  cancelInvoiceAction: (invoiceId: string) => Promise<void>;
}) {
  const paidPlans = useMemo(() => plans.filter((p) => p.priceMonthlyRub > 0), [plans]);
  const initialCode =
    paidPlans.find((p) => p.code.toLowerCase() === currentPlanCode.toLowerCase())?.code ??
    paidPlans[0]?.code ??
    "";
  const [selectedCode, setSelectedCode] = useState(initialCode);
  const [periodMonths, setPeriodMonths] = useState<number>(1);
  const [showCanceled, setShowCanceled] = useState(false);

  const selectedPlan = paidPlans.find((p) => p.code === selectedCode) ?? paidPlans[0];
  const computedTotal = useMemo(() => {
    if (!selectedPlan) return 0;
    if (periodMonths === 12 && selectedPlan.priceYearlyRub > 0) {
      return selectedPlan.priceYearlyRub;
    }
    return selectedPlan.priceMonthlyRub * periodMonths;
  }, [selectedPlan, periodMonths]);

  const yearlySaving = useMemo(() => {
    if (!selectedPlan || periodMonths !== 12 || selectedPlan.priceYearlyRub <= 0) return 0;
    return Math.max(0, selectedPlan.priceMonthlyRub * 12 - selectedPlan.priceYearlyRub);
  }, [selectedPlan, periodMonths]);

  const pendingInvoices = invoices.filter((i) => i.status === "PENDING");
  const canceledInvoices = invoices.filter((i) => i.status === "CANCELED");
  const visibleInvoices = showCanceled
    ? invoices
    : invoices.filter((i) => i.status !== "CANCELED");

  return (
    <div className="space-y-5">
      {/* Продление / смена тарифа и выставление счёта */}
      {paidPlans.length > 0 && (
        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="mb-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Продлить или сменить тариф
            </div>
            <p className="muted mt-1 text-xs">
              Выберите тариф и срок — сформируется счёт на оплату. После оплаты администратор платформы подтвердит платёж, и подписка продлится автоматически.
            </p>
          </div>

          <form action={requestInvoiceAction} className="space-y-3">
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {paidPlans.map((pl) => {
                const isSelected = pl.code === selectedPlan?.code;
                const isCurrent = pl.code.toLowerCase() === currentPlanCode.toLowerCase();
                return (
                  <label
                    key={pl.code}
                    className={
                      "cursor-pointer rounded-2xl border p-3 transition " +
                      (isSelected
                        ? "border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/30 dark:border-emerald-400 dark:bg-emerald-950/40"
                        : "border-slate-200 bg-white/70 hover:border-emerald-300 dark:border-slate-800 dark:bg-slate-900/50")
                    }
                  >
                    <input
                      type="radio"
                      name="planCode"
                      value={pl.code}
                      checked={isSelected}
                      onChange={() => setSelectedCode(pl.code)}
                      className="sr-only"
                    />
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[#0f241b] dark:text-white">{pl.name}</span>
                      {isCurrent && <Badge tone="green">Текущий</Badge>}
                    </div>
                    <div className="mt-1 text-base font-bold tabular-nums text-[#116b35] dark:text-emerald-300">
                      {pl.priceMonthlyRub.toLocaleString("ru-RU")} ₽
                      <span className="text-xs font-normal text-slate-500"> / мес</span>
                    </div>
                    <div className="muted mt-1.5 text-[11px] leading-relaxed">
                      Договоров: {pl.maxContractsLabel} · Сотрудников: {pl.maxUsersLabel} · Сделок: {pl.maxDealsLabel}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block text-xs">
                <span className="muted">Период оплаты</span>
                <select
                  name="periodMonths"
                  value={periodMonths}
                  onChange={(e) => setPeriodMonths(Number(e.target.value))}
                  className="input mt-1"
                >
                  {PERIOD_OPTIONS.map((o) => (
                    <option key={o.months} value={o.months}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="muted">Способ оплаты</span>
                <select name="paymentMethod" defaultValue={PAYMENT_METHODS[0]} className="input mt-1">
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block text-xs">
                <span className="muted">Комментарий (необязательно)</span>
                <input
                  name="comment"
                  placeholder="Например: реквизиты или номер перевода"
                  className="input mt-1"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/20 bg-emerald-50/50 px-4 py-3 dark:border-emerald-400/15 dark:bg-emerald-950/30">
              <div>
                <div className="text-xs text-slate-600 dark:text-slate-300">
                  К оплате за «{selectedPlan?.name}» ({periodMonths} мес.):
                </div>
                <div className="flex flex-wrap items-baseline gap-2">
                  <span className="text-lg font-bold tabular-nums text-[#0f241b] dark:text-white">
                    {computedTotal.toLocaleString("ru-RU")} ₽
                  </span>
                  {yearlySaving > 0 && (
                    <Badge tone="green">Экономия {yearlySaving.toLocaleString("ru-RU")} ₽ за год</Badge>
                  )}
                </div>
              </div>
              <SubmitButton className="btn">Выставить счёт на оплату</SubmitButton>
            </div>
          </form>
        </div>
      )}

      {/* Инструкция для ожидающих оплаты счетов */}
      {pendingInvoices.length > 0 && (
        <div className="rounded-2xl border border-amber-300/60 bg-amber-50/80 p-3.5 text-xs text-amber-950 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100">
          <div className="font-semibold">
            У вас есть счета, ожидающие оплаты ({pendingInvoices.length})
          </div>
          <p className="mt-1 opacity-90">
            После оплаты укажите номер счёта (например, <span className="font-mono font-semibold">{pendingInvoices[0].number}</span>) в назначении платежа или отправьте квитанцию в поддержку ГораСчёт — администратор отметит оплату, и подписка активируется сразу.
          </p>
        </div>
      )}

      {/* История счетов: мобильные карточки + таблица на десктопе */}
      <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Счета на подписку ({visibleInvoices.length})
          </div>
          {canceledInvoices.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCanceled((v) => !v)}
              className="btn-sec btn-sm text-xs"
            >
              {showCanceled
                ? "Скрыть отменённые (" + canceledInvoices.length + ")"
                : "Показать отменённые (" + canceledInvoices.length + ")"}
            </button>
          )}
        </div>

        {visibleInvoices.length === 0 ? (
          <Empty>
            {canceledInvoices.length > 0
              ? "Активных и оплаченных счетов пока нет. Нажмите «Показать отменённые», чтобы увидеть историю отменённых счетов."
              : "Счетов на подписку пока нет — выберите тариф выше, чтобы выставить счёт."}
          </Empty>
        ) : (
          <>
            {/* Mobile cards */}
            <div className="space-y-2.5 sm:hidden">
              {visibleInvoices.map((inv) => (
                <div
                  key={inv.id}
                  className="rounded-2xl border border-slate-200/80 bg-white/80 p-3.5 text-xs dark:border-slate-800 dark:bg-slate-900/60"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#0f241b] dark:text-white">{inv.number}</span>
                    <Badge tone={inv.status === "PAID" ? "green" : inv.status === "PENDING" ? "amber" : "slate"}>
                      {inv.statusLabel}
                    </Badge>
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-2">
                    <span className="text-slate-600 dark:text-slate-300">
                      {inv.planName} · {inv.periodMonths} мес.
                    </span>
                    <span className="text-sm font-bold tabular-nums text-[#0f241b] dark:text-white">
                      {inv.amountRub.toLocaleString("ru-RU")} ₽
                    </span>
                  </div>
                  <div className="muted mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
                    <span>Создан: {inv.createdAtText}</span>
                    {inv.status === "PAID" && inv.paidAtText && (
                      <span className="text-[#148f47] dark:text-emerald-400">Оплачен: {inv.paidAtText}</span>
                    )}
                    {inv.status === "PENDING" && inv.dueAtText && <span>Оплатить до: {inv.dueAtText}</span>}
                    {inv.paymentMethod && <span>Способ: {inv.paymentMethod}</span>}
                  </div>
                  {inv.comment && (
                    <div
                      className={
                        "mt-2 rounded-xl px-2.5 py-1.5 text-[11px] " +
                        (inv.status === "CANCELED"
                          ? "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                          : "bg-emerald-50/60 text-slate-700 dark:bg-emerald-950/30 dark:text-slate-300")
                      }
                    >
                      {inv.comment}
                    </div>
                  )}
                  {inv.status === "PENDING" && (
                    <div className="mt-2.5 flex justify-end">
                      <form action={cancelInvoiceAction.bind(null, inv.id)}>
                        <SubmitButton
                          className="btn-sec btn-sm text-rose-600"
                          confirm={"Отменить заявку на счёт " + inv.number + "?"}
                        >
                          Отменить заявку
                        </SubmitButton>
                      </form>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Desktop table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs text-slate-500 dark:border-slate-800">
                    <th className="py-2 pr-3">Номер</th>
                    <th className="py-2 pr-3">Тариф и период</th>
                    <th className="py-2 pr-3">Сумма</th>
                    <th className="py-2 pr-3">Статус</th>
                    <th className="py-2 pr-3">Срок / оплата</th>
                    <th className="py-2 pr-3">Комментарий / причина</th>
                    <th className="py-2 text-right"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {visibleInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="py-2.5 pr-3 font-mono text-xs font-semibold">{inv.number}</td>
                      <td className="py-2.5 pr-3 text-xs">
                        <div className="font-medium">{inv.planName}</div>
                        <div className="muted">{inv.periodMonths} мес.{inv.paymentMethod ? " · " + inv.paymentMethod : ""}</div>
                      </td>
                      <td className="py-2.5 pr-3 font-semibold tabular-nums whitespace-nowrap">
                        {inv.amountRub.toLocaleString("ru-RU")} ₽
                      </td>
                      <td className="py-2.5 pr-3">
                        <Badge tone={inv.status === "PAID" ? "green" : inv.status === "PENDING" ? "amber" : "slate"}>
                          {inv.statusLabel}
                        </Badge>
                      </td>
                      <td className="py-2.5 pr-3 text-xs whitespace-nowrap">
                        {inv.status === "PAID" && inv.paidAtText
                          ? "Оплачен " + inv.paidAtText
                          : inv.status === "PENDING" && inv.dueAtText
                            ? "До " + inv.dueAtText
                            : inv.createdAtText}
                      </td>
                      <td className="muted max-w-xs py-2.5 pr-3 text-xs">
                        {inv.comment ?? (inv.status === "CANCELED" ? "Отменён администратором" : "—")}
                      </td>
                      <td className="py-2.5 text-right">
                        {inv.status === "PENDING" && (
                          <form action={cancelInvoiceAction.bind(null, inv.id)}>
                            <SubmitButton
                              className="btn-sec btn-sm text-rose-600"
                              confirm={"Отменить заявку на счёт " + inv.number + "?"}
                            >
                              Отменить
                            </SubmitButton>
                          </form>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
