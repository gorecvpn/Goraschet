"use client";

import { useState, useTransition } from "react";
import type { ReminderKindCode } from "@/lib/remindersPure";
import {
  logManualReminderAction,
  sendBotReminderAction,
} from "@/app/(app)/reminders/actions";

interface ReminderActionsProps {
  contractId: string;
  paymentId: string;
  clientId: string;
  kind: ReminderKindCode;
  messageText: string;
  waUrl: string;
  tgUrl: string;
  canSendBot: boolean;
  compact?: boolean;
}

export function ReminderActions({
  contractId,
  paymentId,
  clientId,
  kind,
  messageText,
  waUrl,
  tgUrl,
  canSendBot,
  compact = false,
}: ReminderActionsProps) {
  const [copied, setCopied] = useState(false);
  const [botStatus, setBotStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, startTransition] = useTransition();

  function trackManual(channel: "WHATSAPP_MANUAL" | "TELEGRAM_MANUAL" | "SMS_COPY") {
    void logManualReminderAction({
      contractId,
      paymentId,
      clientId,
      channel,
      kind,
      messageText,
    });
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(messageText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      trackManual("SMS_COPY");
    } catch {
      // clipboard unavailable
    }
  }

  function handleBotSend() {
    setBotStatus(null);
    startTransition(async () => {
      const res = await sendBotReminderAction({
        contractId,
        paymentId,
        clientId,
        kind,
        messageText,
      });
      setBotStatus({ ok: res.ok, text: res.message });
    });
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <a
          href={waUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackManual("WHATSAPP_MANUAL")}
          className="btn btn-sm"
        >
          {compact ? "WhatsApp" : "Отправить в WhatsApp"}
        </a>
        <a
          href={tgUrl}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => trackManual("TELEGRAM_MANUAL")}
          className="btn-sec btn-sm"
        >
          {compact ? "Telegram" : "Открыть в Telegram"}
        </a>
        <button type="button" onClick={handleCopy} className="btn-sec btn-sm">
          {copied ? "✓ Скопировано" : compact ? "Скопировать" : "Скопировать текст"}
        </button>
        {canSendBot && (
          <button
            type="button"
            disabled={pending}
            onClick={handleBotSend}
            className="btn-sec btn-sm border-emerald-300 text-emerald-700 hover:bg-emerald-50 dark:border-emerald-800 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            {pending ? "Отправка..." : "Отправить ботом сейчас"}
          </button>
        )}
      </div>
      {botStatus && (
        <p
          className={
            "text-xs " +
            (botStatus.ok
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400")
          }
        >
          {botStatus.ok ? "✓ " : "✕ "}
          {botStatus.text}
        </p>
      )}
    </div>
  );
}
