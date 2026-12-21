"use client";

import { useMemo } from "react";
import { formatRub } from "@/lib/money";
import { createOfflineDebtorContactOp, createOfflineWhatsappReminderOp, type OfflineContactType } from "@/lib/offlineSyncPure";
import { PageHeader, Stat, Money } from "@/components/ui";
import { DebtorsList } from "@/components/lists/DebtorsList";
import { buildDebtorDataFromSnapshot } from "@/lib/offlineViewAdapters";
import { todayLocalIso, type OfflineViewCtx } from "./offlineHelpers";

export function OfflineDebtorsTab({
  ctx,
  initialTab = "all",
}: {
  ctx: OfflineViewCtx;
  initialTab?: string;
}) {
  const { snapshot, enqueueOp, showNotice, downloadCsv } = ctx;
  const today = todayLocalIso();
  const canPay = snapshot.permissions?.canTakePayments ?? snapshot.canTakePayments;
  const isOwner = snapshot.permissions?.isOwner ?? true;
  const prefix = snapshot.org?.contractPrefix ?? "№";

  const { rows, buckets, totalOverdue } = useMemo(
    () => buildDebtorDataFromSnapshot(snapshot, today),
    [snapshot, today],
  );

  async function addContact(contractId: string, fd: FormData): Promise<void> {
    const c = snapshot.contracts.find((x) => x.id === contractId);
    if (!c) return;
    const rawType = String(fd.get("type") ?? "PROMISE").toUpperCase();
    const validTypes: OfflineContactType[] = ["CALL", "MESSAGE", "VISIT", "PROMISE", "NOTE"];
    const contactType: OfflineContactType = validTypes.includes(rawType as OfflineContactType)
      ? (rawType as OfflineContactType)
      : "NOTE";
    const promiseDate = String(fd.get("promiseDate") ?? "").trim() || undefined;
    const amtStr = String(fd.get("promiseAmount") ?? "").replace(",", ".").replace(/\s+/g, "");
    const amtRub = parseFloat(amtStr);
    const promiseAmount = Number.isFinite(amtRub) && amtRub > 0 ? Math.round(amtRub * 100) : undefined;
    const text = String(fd.get("text") ?? "").trim() || undefined;

    const op = createOfflineDebtorContactOp({
      contractId: c.id,
      contractNumber: c.number,
      clientName: c.clientName,
      type: contactType,
      text,
      promiseDate: contactType === "PROMISE" ? promiseDate : undefined,
      promiseAmount: contactType === "PROMISE" ? promiseAmount : undefined,
    });
    await enqueueOp(op, "Контакт сохранён и поставлен в очередь синхронизации");
  }

  async function remindNow(contractId: string): Promise<void> {
    const c = snapshot.contracts.find((x) => x.id === contractId);
    if (!c) return;
    if (!c.clientPhone) {
      showNotice("err", "У клиента не указан номер телефона");
      return;
    }
    const dueAmt = c.overdueAmount > 0 ? c.overdueAmount : c.nextDueAmount || c.monthlyPayment;
    const text =
      "Ассаляму алейкум, " +
      c.clientName +
      "! Напоминаем об оплате по договору " +
      prefix +
      c.number +
      " (" +
      c.productName +
      "). Сумма к оплате: " +
      formatRub(dueAmt) +
      ".";
    const op = createOfflineWhatsappReminderOp({
      contractId: c.id,
      contractNumber: c.number,
      clientPhone: c.clientPhone,
      clientName: c.clientName,
      text,
    });
    await enqueueOp(op, "WhatsApp-напоминание поставлено в очередь (уйдёт при появлении сети)");
  }

  return (
    <div>
      <PageHeader
        title="Должники"
        subtitle={"Всего просрочено: " + formatRub(totalOverdue) + " · без штрафов и пеней"}
        actions={
          isOwner && (
            <button type="button" onClick={() => downloadCsv("debtors")} className="btn-sec">
              Excel
            </button>
          )
        }
      />
      <div className="stagger mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {buckets.map((b) => (
          <Stat
            key={b.label}
            label={"Просрочка " + b.label}
            value={<Money v={b.sum} />}
            tone={b.sum ? "bad" : "default"}
          />
        ))}
      </div>
      <DebtorsList
        key={initialTab}
        rows={rows}
        initialTab={initialTab}
        canPay={canPay}
        todayIso={today}
        backBase="/debtors"
        addContact={addContact}
        remindNow={remindNow}
      />
    </div>
  );
}
