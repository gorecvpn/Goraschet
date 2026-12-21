"use client";

import { useState } from "react";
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
  const [waState, setWaState] = useState<"idle" | "sending">("idle");
  const [waMsg, setWaMsg] = useState<{ tone: "ok" | "warn" | "err"; text: string; fallback?: boolean } | null>(null);

  const pdfUrl = "/api/payments/" + encodeURIComponent(data.id) + "/receipt/pdf";
  const pdfFileName = "kvitanciya-" + (data.id.replace(/[^a-zA-Z0-9_-]/g, "").slice(-8) || "oplata") + ".pdf";

  const isOfflineMode = () =>
    typeof window !== "undefined" &&
    (navigator.onLine === false ||
      window.location.pathname.startsWith("/offline") ||
      data.id.startsWith("local-"));

  const fetchPdfFile = async (): Promise<File | null> => {
    try {
      const res = await fetch(pdfUrl, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) return null;
      const blob = await res.blob();
      return new File([blob], pdfFileName, { type: "application/pdf" });
    } catch {
      return null;
    }
  };

  const trySharePdf = async (): Promise<boolean> => {
    if (typeof navigator === "undefined" || typeof navigator.share !== "function") return false;
    const file = await fetchPdfFile();
    if (!file) return false;
    try {
      if (navigator.canShare && !navigator.canShare({ files: [file] })) return false;
      await navigator.share({
        files: [file],
        title: "Квитанция об оплате № " + data.receiptNumber,
        text: "Квитанция об оплате по договору " + data.contractNumberLabel,
      });
      return true;
    } catch {
      return false;
    }
  };

  const sendPdfToWhatsapp = async () => {
    if (waState === "sending") return;
    setWaMsg(null);
    if (isOfflineMode()) {
      setWaMsg({
        tone: "warn",
        text:
          data.id.startsWith("local-") && navigator.onLine !== false
            ? "Эта оплата ещё не синхронизирована с сервером. Дождитесь синхронизации и повторите отправку."
            : "Для отправки PDF в WhatsApp нужен интернет",
      });
      return;
    }
    setWaState("sending");
    try {
      const res = await fetch("/api/payments/" + encodeURIComponent(data.id) + "/receipt/whatsapp", {
        method: "POST",
        credentials: "same-origin",
      });
      const body = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        phone?: string;
        error?: string;
        code?: string;
      };
      if (res.ok && body.ok) {
        setWaMsg({
          tone: "ok",
          text: "PDF-квитанция отправлена в WhatsApp на " + (body.phone || data.clientPhone),
        });
        return;
      }
      if (body.code === "WHATSAPP_NOT_CONNECTED") {
        const shared = await trySharePdf();
        if (!shared) setWaMsg({ tone: "warn", text: body.error || "WhatsApp компании не подключён.", fallback: true });
        return;
      }
      setWaMsg({ tone: "err", text: body.error || "Не удалось отправить PDF-квитанцию в WhatsApp", fallback: true });
    } catch {
      setWaMsg({ tone: "warn", text: "Для отправки PDF в WhatsApp нужен интернет", fallback: true });
    } finally {
      setWaState("idle");
    }
  };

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
        <button
          type="button"
          onClick={() => void sendPdfToWhatsapp()}
          disabled={waState === "sending"}
          className="btn print:hidden"
        >
          {waState === "sending" ? (
            <>
              <span
                aria-hidden="true"
                className="mr-2 inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white align-[-2px]"
              />
              Отправка…
            </>
          ) : (
            "Отправить PDF в WhatsApp"
          )}
        </button>
        <a
          href={pdfUrl}
          target="_blank"
          rel="noreferrer"
          className="btn-sec print:hidden"
          onClick={(e) => {
            if (isOfflineMode()) {
              e.preventDefault();
              setWaMsg({ tone: "warn", text: "Для скачивания PDF-квитанции нужен интернет" });
            }
          }}
        >
          Скачать PDF
        </a>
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
      {waMsg && (
        <div
          role="status"
          className={
            "no-print print:hidden mb-4 rounded-2xl border px-4 py-3 text-sm " +
            (waMsg.tone === "ok"
              ? "border-emerald-200 bg-[#e9fbf1] text-[#0f6d34] dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
              : waMsg.tone === "warn"
                ? "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
                : "border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200")
          }
        >
          <div>{waMsg.text}</div>
          {waMsg.fallback && (
            <div className="mt-2 flex flex-wrap gap-2">
              <a href={pdfUrl} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
                Скачать PDF
              </a>
              <AppLink href="/settings?tab=reminders" className="btn-sec btn-sm">
                Настройки WhatsApp
              </AppLink>
              <button type="button" onClick={() => void trySharePdf()} className="btn-sec btn-sm">
                Поделиться PDF…
              </button>
            </div>
          )}
        </div>
      )}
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
