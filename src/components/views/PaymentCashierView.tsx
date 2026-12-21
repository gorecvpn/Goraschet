"use client";

import { useState, type FormEvent, type ReactNode } from "react";
import { PageHeader, Card, Money } from "@/components/ui";
import { Flash } from "@/components/Flash";
import { PaymentDesk, type DeskContract } from "@/components/PaymentDesk";
import { PaymentSubmitForm } from "@/components/PaymentSubmitForm";
import { AppLink } from "@/components/AppNavigationContext";
import { parseRub } from "@/lib/money";
import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";

export type CashierCashbox = { id: string; name: string };

export type CashierDone = {
  paymentId: string;
  contractId: string;
  amount: number;
  clientName: string;
  contractLabel: string;
};

export type CashierOfflineInput = {
  contractId: string;
  cashboxId: string;
  amount: number;
  paidAt: string;
  comment: string;
};

/**
 * Единая страница «Касса: принять оплату» для онлайн (/payments/new) и офлайн (/offline).
 * Онлайн: обычная серверная отправка через PaymentSubmitForm.
 * Офлайн: onSubmitOffline кладёт оплату в локальную очередь и возвращает данные для плашки «Принято …».
 */
export function PaymentCashierView({
  contracts,
  initial,
  cashboxes,
  today,
  err,
  done,
  formKey,
  onSubmitOffline,
  onCloseOffline,
}: {
  contracts: DeskContract[];
  initial?: string;
  cashboxes: CashierCashbox[];
  today: string;
  err?: string;
  done?: CashierDone | null;
  formKey?: string;
  onSubmitOffline?: (input: CashierOfflineInput) => Promise<CashierDone | null>;
  onCloseOffline?: () => void;
}) {
  const offline = !!onSubmitOffline;
  const [localDone, setLocalDone] = useState<CashierDone | null>(null);
  const [localErr, setLocalErr] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [resetKey, setResetKey] = useState(0);
  const shownDone = offline ? localDone : done ?? null;

  async function handleOfflineSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!onSubmitOffline || pending) return;
    const fd = new FormData(e.currentTarget);
    const contractId = String(fd.get("contractId") ?? "");
    const cashboxId = String(fd.get("cashboxId") ?? "");
    const paidAt = String(fd.get("date") ?? "") || today;
    const comment = String(fd.get("note") ?? "");
    setLocalErr(null);
    if (!contractId) {
      setLocalErr("Выберите договор");
      return;
    }
    if (!cashboxId) {
      setLocalErr("Выберите кассу");
      return;
    }
    let amount = 0;
    try {
      amount = parseRub(String(fd.get("amount") ?? ""));
    } catch (ex) {
      setLocalErr(ex instanceof Error ? ex.message : "Некорректная сумма");
      return;
    }
    if (!(amount > 0)) {
      setLocalErr("Сумма должна быть больше нуля");
      return;
    }
    setPending(true);
    try {
      const res = await onSubmitOffline({ contractId, cashboxId, amount, paidAt, comment });
      if (res) {
        playSuccessSound();
        triggerHaptic(15);
        setLocalDone(res);
        setResetKey((k) => k + 1);
        if (typeof window !== "undefined") window.scrollTo({ top: 0, behavior: "instant" });
      }
    } catch (ex) {
      setLocalErr(ex instanceof Error ? ex.message : "Не удалось сохранить оплату");
    } finally {
      setPending(false);
    }
  }

  const fields: ReactNode = (
    <>
      <PaymentDesk contracts={contracts} initial={initial} />
      <div className="grid gap-2 sm:grid-cols-3">
        <label className="block"><span className="label">Касса</span><select name="cashboxId" className="input">{cashboxes.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
        <label className="block"><span className="label">Дата</span><input name="date" type="date" required defaultValue={today} className="input" /></label>
        <label className="block"><span className="label">Комментарий</span><input name="note" className="input" /></label>
      </div>
    </>
  );

  return (
    <div className="max-w-5xl">
      <Flash err={offline ? undefined : err} />
      {offline && onCloseOffline ? (
        <div className="no-print mb-3 flex justify-end">
          <button type="button" onClick={onCloseOffline} className="btn-sec btn-sm rounded-full px-4">← К оплатам</button>
        </div>
      ) : null}
      <PageHeader title="Касса: принять оплату" />
      {shownDone && (
        <div className="page-enter mb-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-sm dark:border-emerald-900 dark:bg-emerald-950/40">
          <span>Принято <Money v={shownDone.amount} /> — {shownDone.clientName}, {shownDone.contractLabel}. Следующий клиент?</span>
          <span className="flex gap-2"><AppLink href={"/payments/" + shownDone.paymentId + "/receipt"} className="btn btn-sm">Квитанция</AppLink><AppLink href={"/contracts/" + shownDone.contractId} className="btn-sec btn-sm">Договор</AppLink></span>
        </div>
      )}
      <Card>
        {cashboxes.length === 0 ? <p className="muted text-sm">Нет доступных касс. Попросите владельца назначить вам кассу.</p> : offline ? (
          <form key={resetKey} onSubmit={handleOfflineSubmit} className="space-y-3">
            {localErr && (
              <div role="alert" className="flex items-center gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs text-white">!</span>
                <span>{localErr}</span>
              </div>
            )}
            {fields}
            <button type="submit" disabled={pending} className="btn w-full py-2.5">{pending ? "Принимаем…" : "Принять оплату"}</button>
          </form>
        ) : (
          <PaymentSubmitForm key={formKey ?? "new"} submitLabel="Принять оплату">
            <input type="hidden" name="back" value="/payments/new" />
            {fields}
          </PaymentSubmitForm>
        )}
      </Card>
    </div>
  );
}
