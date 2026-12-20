"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Badge, Card } from "@/components/ui";

export interface ReminderLogPreview {
  id: string;
  channel: string;
  kind: string;
  status: string;
  errorText: string | null;
  sentAtLabel: string;
}

interface RunReport {
  checked: number;
  sentTelegram: number;
  skippedTelegram: number;
  failedTelegram: number;
  whatsappCreated: number;
  whatsappSent: number;
  whatsappSkipped: string[];
}

const KIND_LABELS: Record<string, string> = {
  UPCOMING: "Заранее",
  DUE_TODAY: "В день платежа",
  GENTLE_OVERDUE: "При задержке",
};

const CHANNEL_LABELS: Record<string, string> = {
  TELEGRAM_AUTO: "Telegram (авто)",
  TELEGRAM_MANUAL: "Telegram (ручн.)",
  WHATSAPP_AUTO: "WhatsApp (авто)",
  WHATSAPP_MANUAL: "WhatsApp",
  SMS_COPY: "Текст",
};

export function RemindersRunCard({
  remindersEnabled,
  whatsappEnabled = false,
  hasTelegramToken,
  clientsWithTelegram,
  lastSentLabel,
  recentLogs,
}: {
  remindersEnabled: boolean;
  whatsappEnabled?: boolean;
  hasTelegramToken: boolean;
  clientsWithTelegram: number;
  lastSentLabel: string | null;
  recentLogs: ReminderLogPreview[];
}) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [report, setReport] = useState<RunReport | null>(null);
  const [error, setError] = useState<string | null>(null);

  const runNow = async () => {
    setRunning(true);
    setError(null);
    setReport(null);
    try {
      const res = await fetch("/api/reminders/run", { method: "POST" });
      const data = (await res.json()) as Partial<RunReport> & { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Не удалось запустить проверку напоминаний");
        return;
      }
      setReport({
        checked: data.checked ?? 0,
        sentTelegram: data.sentTelegram ?? 0,
        skippedTelegram: data.skippedTelegram ?? 0,
        failedTelegram: data.failedTelegram ?? 0,
        whatsappCreated: data.whatsappCreated ?? 0,
        whatsappSent: data.whatsappSent ?? 0,
        whatsappSkipped: data.whatsappSkipped ?? [],
      });
      router.refresh();
    } catch {
      setError("Ошибка сети при запуске проверки");
    } finally {
      setRunning(false);
    }
  };

  return (
    <Card
      title="Статус автонапоминаний"
      actions={
        <button
          type="button"
          disabled={running}
          onClick={runNow}
          className="btn btn-sm"
        >
          {running ? "Проверка…" : "Запустить проверку сейчас"}
        </button>
      }
    >
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <Badge tone={whatsappEnabled || remindersEnabled ? "green" : "slate"}>
          {whatsappEnabled || remindersEnabled ? "Автонапоминания включены" : "Автонапоминания выключены"}
        </Badge>
        <Badge tone={whatsappEnabled ? "green" : "slate"}>
          {whatsappEnabled ? "WhatsApp: включён" : "WhatsApp: выключен"}
        </Badge>
        {hasTelegramToken && (
          <Badge tone="green">Telegram-бот подключён</Badge>
        )}
        {(hasTelegramToken || clientsWithTelegram > 0) && (
          <Badge tone="slate">Клиентов с Telegram ID: {clientsWithTelegram}</Badge>
        )}
        <span className="muted">
          Последняя отправка: <b>{lastSentLabel ?? "ещё не было"}</b>
        </span>
      </div>

      <p className="muted mb-3 text-xs">
        Серверный планировщик проверяет расписание автоматически. Вы также можете запустить проверку вручную в любой момент — повторные уведомления за тот же день не дублируются.
      </p>

      {error && (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {report && (
        <div className="mb-3 rounded-2xl border border-emerald-500/20 bg-emerald-50/70 p-3 text-xs text-[#0d2118] dark:border-emerald-400/20 dark:bg-emerald-950/35 dark:text-emerald-100">
          <div className="font-semibold">Результат проверки:</div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            <span>Проверено в Telegram: <b>{report.checked}</b></span>
            <span>Отправлено: <b>{report.sentTelegram}</b></span>
            <span>Уже отправлялись сегодня: <b>{report.skippedTelegram}</b></span>
            {report.failedTelegram > 0 && (
              <span className="text-rose-600 dark:text-rose-300">Ошибок: <b>{report.failedTelegram}</b></span>
            )}
            <span>Задач WhatsApp: <b>{report.whatsappCreated}</b></span>
          </div>
          {!whatsappEnabled && !hasTelegramToken && (
            <div className="muted mt-1">
              Подключите WhatsApp и включите автонапоминания в форме ниже, чтобы сообщения уходили клиентам автоматически.
            </div>
          )}
          {report.whatsappSkipped.length > 0 && (
            <div className="muted mt-1">{report.whatsappSkipped.join("; ")}</div>
          )}
        </div>
      )}

      {recentLogs.length > 0 && (
        <div className="border-t border-[#0f2d1e]/[0.06] pt-3 dark:border-emerald-400/10">
          <div className="muted mb-2 text-xs font-medium">Последние отправки</div>
          <ul className="space-y-1.5 text-xs">
            {recentLogs.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <Badge tone={l.status === "SENT" ? "green" : "red"}>
                    {l.status === "SENT" ? "Отправлено" : "Ошибка"}
                  </Badge>
                  <span>{CHANNEL_LABELS[l.channel] ?? l.channel}</span>
                  <span className="muted">· {KIND_LABELS[l.kind] ?? l.kind}</span>
                  {l.errorText && <span className="text-rose-600 dark:text-rose-300">({l.errorText})</span>}
                </div>
                <span className="muted">{l.sentAtLabel}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </Card>
  );
}
