"use client";
import { useMemo, useState } from "react";
import { SubmitButton } from "./SubmitButton";

export interface AdminPaymentContractOption {
  id: string;
  orgId: string;
  orgName: string;
  label: string;
  remainingRub: string;
}

export interface AdminPaymentCashboxOption {
  id: string;
  orgId: string;
  name: string;
}

export function AdminAcceptPaymentForm({
  action,
  contracts,
  cashboxes,
  todayIso,
  returnTo,
}: {
  action: (fd: FormData) => void | Promise<void>;
  contracts: AdminPaymentContractOption[];
  cashboxes: AdminPaymentCashboxOption[];
  todayIso: string;
  returnTo: string;
}) {
  const [contractId, setContractId] = useState(contracts[0]?.id ?? "");

  const selectedContract = useMemo(
    () => contracts.find((c) => c.id === contractId) ?? contracts[0] ?? null,
    [contracts, contractId],
  );

  const orgCashboxes = useMemo(
    () => (selectedContract ? cashboxes.filter((b) => b.orgId === selectedContract.orgId) : []),
    [cashboxes, selectedContract],
  );

  if (contracts.length === 0) {
    return <p className="muted text-sm">Нет активных договоров для приёма оплаты.</p>;
  }

  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="returnTo" value={returnTo} />
      <div>
        <label className="lbl">Активный договор</label>
        <select
          name="contractId"
          className="inp"
          required
          value={contractId}
          onChange={(e) => setContractId(e.target.value)}
        >
          {contracts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
        {selectedContract && (
          <div className="muted mt-1 text-xs">
            Компания: <b>{selectedContract.orgName}</b> · Остаток по договору: <b>{selectedContract.remainingRub} ₽</b>
          </div>
        )}
      </div>

      <div>
        <label className="lbl">Касса компании</label>
        {orgCashboxes.length === 0 ? (
          <p className="rounded-xl bg-amber-50 p-2.5 text-xs text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            У этой компании нет активных касс. Сначала создайте кассу в разделе «Кассы и активы».
          </p>
        ) : (
          <select name="cashboxId" className="inp" required key={selectedContract?.orgId ?? "none"}>
            {orgCashboxes.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        )}
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <label className="lbl">Сумма оплаты, ₽</label>
          <input
            name="amount"
            type="number"
            step="0.01"
            min="0.01"
            className="inp tabular-nums"
            required
            placeholder="5000"
          />
        </div>
        <div>
          <label className="lbl">Дата платежа</label>
          <input name="date" type="date" className="inp tabular-nums" required defaultValue={todayIso} />
        </div>
      </div>

      <div>
        <label className="lbl">Комментарий</label>
        <input name="note" className="inp" placeholder="Наличные / перевод, принято администратором" />
      </div>

      <SubmitButton className="btn w-full" disabled={orgCashboxes.length === 0}>
        Принять оплату и пересчитать график
      </SubmitButton>
    </form>
  );
}
