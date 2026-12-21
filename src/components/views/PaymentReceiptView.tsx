"use client";

import { AppLink } from "@/components/AppNavigationContext";
import { PrintButton } from "@/components/PrintButton";
import { formatRub } from "@/lib/money";
import { waLink } from "@/lib/normalize";

export interface PaymentReceiptData {
  id: string;
  receiptNumber: string;
  orgName: string;
  amount: number;
  contractId: string;
  contractNumberLabel: string;
  contractStartDateLabel: string;
  clientName: string;
  clientPhone: string;
  productName: string;
  paymentKindLabel: string;
  paymentDateLabel: string;
  cashboxName: string;
  receiverName: string;
  remainingAmount: number;
  generatedAtLabel: string;
}

export function PaymentReceiptView({
  data,
  onBack,
  backHref,
}: {
  data: PaymentReceiptData;
  onBack?: () => void;
  backHref?: string;
}) {
  const contractLabel = data.contractStartDateLabel
    ? data.contractNumberLabel + " от " + data.contractStartDateLabel
    : data.contractNumberLabel;

  const rows: [string, string][] = [
    ["Договор", contractLabel],
    ["Покупатель", data.clientName],
    ["Товар", data.productName],
    ["Вид платежа", data.paymentKindLabel],
    ["Дата оплаты", data.paymentDateLabel],
    ["Касса", data.cashboxName],
    ["Принял", data.receiverName],
    ["Остаток по договору", formatRub(data.remainingAmount)],
  ];

  const text =
    "Квитанция: оплата " +
    formatRub(data.amount) +
    " по договору " +
    data.contractNumberLabel +
    " от " +
    data.paymentDateLabel +
    ". Остаток: " +
    formatRub(data.remainingAmount) +
    ". " +
    data.orgName;

  return (
    <div>
      <div className="no-print mb-4 flex flex-wrap gap-2">
        {onBack ? (
          <button type="button" onClick={onBack} className="btn-sec">
            ← К оплатам
          </button>
        ) : backHref ? (
          <AppLink href={backHref} className="btn-sec">
            ← К оплатам
          </AppLink>
        ) : null}
        <PrintButton />
        <a
          href={waLink(data.clientPhone, text)}
          target="_blank"
          rel="noreferrer"
          className="btn-sec"
        >
          Отправить в WhatsApp
        </a>
        <AppLink href={"/contracts/" + data.contractId} className="btn-sec">
          К договору
        </AppLink>
      </div>
      <article className="mx-auto max-w-md rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-black shadow-sm print:border-0 print:shadow-none">
        <div className="text-center">
          <div className="text-lg font-semibold">{data.orgName}</div>
          <div className="text-xs text-slate-500">Квитанция № {data.receiptNumber}</div>
        </div>
        <div className="my-5 text-center text-3xl font-bold tabular-nums">{formatRub(data.amount)}</div>
        <dl className="space-y-1.5 text-sm">
          {rows.map(([k, v]) => (
            <div key={k} className="flex justify-between gap-3 border-b border-slate-100 pb-1">
              <dt className="text-slate-500">{k}</dt>
              <dd className="text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-6 text-center text-xs text-slate-400">Сформировано {data.generatedAtLabel}</p>
      </article>
    </div>
  );
}
