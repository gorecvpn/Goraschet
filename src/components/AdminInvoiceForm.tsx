"use client";
import { useState } from "react";
import { PAYMENT_METHODS, suggestInvoiceAmountRub } from "@/lib/billingPure";
import { SubmitButton } from "./SubmitButton";

export interface InvoiceFormOrg {
  id: string;
  name: string;
  plan: string;
}

export interface InvoiceFormPlan {
  code: string;
  name: string;
  priceMonthlyRub: number;
  priceYearlyRub: number;
}

export function AdminInvoiceForm({
  orgs,
  plans,
  defaultOrgId = "",
  defaultPlanCode,
  returnTo = "/admin/billing?tab=invoices",
  action,
}: {
  orgs: InvoiceFormOrg[];
  plans: InvoiceFormPlan[];
  defaultOrgId?: string;
  defaultPlanCode?: string;
  returnTo?: string;
  action: (fd: FormData) => void | Promise<void>;
}) {
  const initialOrg = orgs.find((o) => o.id === defaultOrgId) ?? orgs[0];
  const initialPlan =
    plans.find((p) => p.code === (defaultPlanCode ?? initialOrg?.plan)) ?? plans[0];

  const [orgId, setOrgId] = useState(initialOrg?.id ?? "");
  const [planCode, setPlanCode] = useState(initialPlan?.code ?? "");
  const [periodMonths, setPeriodMonths] = useState(1);
  const [amountRub, setAmountRub] = useState(
    initialPlan ? String(suggestInvoiceAmountRub(initialPlan, 1)) : "0",
  );

  function updateSuggested(nextPlanCode: string, nextMonths: number) {
    const p = plans.find((x) => x.code === nextPlanCode);
    if (p) {
      setAmountRub(String(suggestInvoiceAmountRub(p, nextMonths)));
    }
  }

  function handleOrgChange(nextOrgId: string) {
    setOrgId(nextOrgId);
    const o = orgs.find((x) => x.id === nextOrgId);
    if (o) {
      const matchedPlan = plans.find((p) => p.code === o.plan.toLowerCase());
      if (matchedPlan) {
        setPlanCode(matchedPlan.code);
        updateSuggested(matchedPlan.code, periodMonths);
      }
    }
  }

  function handlePlanChange(nextPlanCode: string) {
    setPlanCode(nextPlanCode);
    updateSuggested(nextPlanCode, periodMonths);
  }

  function handlePeriodChange(nextMonths: number) {
    setPeriodMonths(nextMonths);
    updateSuggested(planCode, nextMonths);
  }

  const defaultDue = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);

  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      <input type="hidden" name="returnTo" value={returnTo} />

      <label className="block text-xs">
        <span className="muted">Компания *</span>
        <select
          name="orgId"
          required
          value={orgId}
          onChange={(e) => handleOrgChange(e.target.value)}
          className="input mt-1"
        >
          <option value="" disabled>
            Выберите компанию
          </option>
          {orgs.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs">
        <span className="muted">Тариф *</span>
        <select
          name="planCode"
          required
          value={planCode}
          onChange={(e) => handlePlanChange(e.target.value)}
          className="input mt-1"
        >
          {plans.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name} ({p.priceMonthlyRub.toLocaleString("ru-RU")} ₽/мес)
            </option>
          ))}
        </select>
      </label>

      <label className="block text-xs">
        <span className="muted">Период *</span>
        <select
          name="periodMonths"
          value={String(periodMonths)}
          onChange={(e) => handlePeriodChange(parseInt(e.target.value, 10) || 1)}
          className="input mt-1"
        >
          <option value="1">1 месяц</option>
          <option value="3">3 месяца</option>
          <option value="6">6 месяцев</option>
          <option value="12">12 месяцев (годовой)</option>
        </select>
      </label>

      <label className="block text-xs">
        <span className="muted">Сумма, ₽ *</span>
        <input
          name="amountRub"
          type="number"
          min={0}
          step={1}
          required
          value={amountRub}
          onChange={(e) => setAmountRub(e.target.value)}
          className="input mt-1 tabular-nums"
        />
      </label>

      <label className="block text-xs">
        <span className="muted">Оплатить до</span>
        <input name="dueAt" type="date" defaultValue={defaultDue} className="input mt-1" />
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

      <label className="block text-xs sm:col-span-2">
        <span className="muted">Комментарий (опционально)</span>
        <input
          name="comment"
          placeholder="Например: счёт на продление подписки по договору"
          className="input mt-1"
        />
      </label>

      <div className="flex items-end">
        <SubmitButton className="btn w-full">Выставить счёт</SubmitButton>
      </div>
    </form>
  );
}
