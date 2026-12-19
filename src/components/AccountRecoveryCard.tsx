"use client";
import { useState } from "react";
import { Badge, Card, Field } from "@/components/ui";

export function AccountRecoveryCard({
  initialRecoveryCount,
  initialTelegramChatId,
  hasOrgTelegramBot,
}: {
  initialRecoveryCount: number;
  initialTelegramChatId: string | null;
  hasOrgTelegramBot: boolean;
}) {
  const [recoveryCount, setRecoveryCount] = useState(initialRecoveryCount);
  const [generatedCodes, setGeneratedCodes] = useState<string[] | null>(null);
  const [copied, setCopied] = useState(false);
  const [genLoading, setGenLoading] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [genError, setGenError] = useState<string | null>(null);

  const [chatId, setChatId] = useState(initialTelegramChatId ?? "");
  const [tgSaving, setTgSaving] = useState(false);
  const [tgNotice, setTgNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const generateCodes = async () => {
    setGenError(null);
    if (!currentPassword) {
      setGenError("Введите текущий пароль");
      return;
    }
    setGenLoading(true);
    setCopied(false);
    try {
      const res = await fetch("/api/account/recovery-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword }),
      });
      const data = (await res.json()) as { codes?: string[]; count?: number; error?: string };
      if (!res.ok || !data.codes) {
        setGenError(data.error ?? "Не удалось создать коды");
        return;
      }
      setCurrentPassword("");
      setGeneratedCodes(data.codes);
      setRecoveryCount(data.count ?? data.codes.length);
    } finally {
      setGenLoading(false);
    }
  };

  const copyCodes = async () => {
    if (!generatedCodes) return;
    try {
      await navigator.clipboard.writeText(generatedCodes.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const saveTelegram = async (sendTest: boolean) => {
    setTgSaving(true);
    setTgNotice(null);
    try {
      const res = await fetch("/api/account/telegram", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ telegramChatId: chatId.trim(), sendTest }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        testSent?: boolean;
        testError?: string;
      };
      if (!res.ok) {
        setTgNotice({ tone: "err", text: data.error ?? "Не удалось сохранить" });
        return;
      }
      if (sendTest) {
        if (data.testSent) {
          setTgNotice({ tone: "ok", text: "Chat ID сохранён, тестовое сообщение отправлено в Telegram." });
        } else {
          setTgNotice({
            tone: "err",
            text: data.testError ? `Chat ID сохранён, но тест не ушёл: ${data.testError}` : "Chat ID сохранён.",
          });
        }
      } else {
        setTgNotice({
          tone: "ok",
          text: chatId.trim() ? "Telegram Chat ID сохранён." : "Привязка Telegram удалена.",
        });
      }
    } finally {
      setTgSaving(false);
    }
  };

  return (
    <Card
      title="Восстановление пароля"
      actions={
        <Badge tone={recoveryCount > 0 ? "green" : "amber"}>
          {recoveryCount > 0 ? `Кодов: ${recoveryCount}` : "Коды не созданы"}
        </Badge>
      }
    >
      <p className="muted mb-4 text-sm">
        Чтобы вы могли самостоятельно восстановить доступ к кабинету без посторонней помощи, сохраните одноразовые коды восстановления и/или привяжите свой Telegram Chat ID.
      </p>

      <div className="space-y-4">
        <div className="rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/70 p-4 dark:border-emerald-400/10 dark:bg-[#0d1d16]/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                Одноразовые коды восстановления
              </div>
              <div className="muted text-xs">
                Каждый код работает один раз. При перегенерации старые коды перестают действовать.
              </div>
            </div>
            <button
              type="button"
              disabled={genLoading}
              onClick={generateCodes}
              className="btn-sec btn-sm"
            >
              {genLoading
                ? "Генерация…"
                : recoveryCount > 0
                  ? "Создать новые 6 кодов"
                  : "Сгенерировать 6 кодов"}
            </button>
          </div>
          <div className="mt-3">
            <Field label="Текущий пароль" className="max-w-sm">
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                placeholder="Для выпуска новых кодов"
                className="input"
              />
            </Field>
            {genError && (
              <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-300">{genError}</p>
            )}
          </div>

          {generatedCodes && (
            <div className="mt-3 rounded-2xl border border-emerald-500/25 bg-emerald-50/70 p-3.5 dark:border-emerald-400/20 dark:bg-emerald-950/35">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#0f6b35] dark:text-emerald-300">
                  Сохраните коды в надёжном месте — они показываются только один раз:
                </span>
                <button type="button" onClick={copyCodes} className="btn btn-sm">
                  {copied ? "Скопировано ✓" : "Скопировать"}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {generatedCodes.map((c) => (
                  <code
                    key={c}
                    className="rounded-xl bg-white/90 px-3 py-2 text-center font-mono text-sm font-bold tracking-wider text-[#0d2118] dark:bg-[#0b1913] dark:text-emerald-200"
                  >
                    {c}
                  </code>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="rounded-2xl border border-[#0f2d1e]/[0.07] bg-white/70 p-4 dark:border-emerald-400/10 dark:bg-[#0d1d16]/70">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-sm font-semibold text-[#0d2118] dark:text-white">
                Сброс пароля через Telegram
              </div>
              <div className="muted text-xs">
                {hasOrgTelegramBot
                  ? "Telegram-бот компании подключён — 6-значный код сброса придёт прямо в чат."
                  : "Чтобы получать коды в Telegram, подключите токен бота в разделе «Напоминания»."}
              </div>
            </div>
            <Badge tone={hasOrgTelegramBot ? "green" : "slate"}>
              {hasOrgTelegramBot ? "Бот подключён" : "Бот не настроен"}
            </Badge>
          </div>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <Field label="Ваш Telegram Chat ID" className="min-w-[200px] flex-1">
              <input
                value={chatId}
                onChange={(e) => setChatId(e.target.value)}
                placeholder="Например: 123456789"
                inputMode="numeric"
                className="input"
              />
            </Field>
            <button
              type="button"
              disabled={tgSaving}
              onClick={() => saveTelegram(false)}
              className="btn-sec btn-sm h-[42px]"
            >
              {tgSaving ? "Сохранение…" : "Сохранить"}
            </button>
            {hasOrgTelegramBot && chatId.trim() && (
              <button
                type="button"
                disabled={tgSaving}
                onClick={() => saveTelegram(true)}
                className="btn btn-sm h-[42px]"
              >
                Сохранить и проверить
              </button>
            )}
          </div>
          {tgNotice && (
            <p
              className={
                "mt-2 text-xs font-medium " +
                (tgNotice.tone === "ok"
                  ? "text-[#148f47] dark:text-emerald-300"
                  : "text-rose-600 dark:text-rose-300")
              }
            >
              {tgNotice.text}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}
