"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, Card, Field } from "@/components/ui";
import { SubmitButton } from "@/components/SubmitButton";
import type { WhatsappProviderCode } from "@/lib/remindersPure";

interface Props {
  action: (fd: FormData) => void | Promise<void>;
  evolutionConfigured: boolean;
  initialEnabled: boolean;
  initialProvider: WhatsappProviderCode;
  initialUrl: string;
  hasToken: boolean;
  reminderDaysBefore: number;
  reminderOnDueDay: boolean;
  templateUpcoming: string;
  templateDueToday: string;
  templateOverdue: string;
  templateVarsHint: string;
  overdueReminderEveryDays: number;
  reminderHourFrom: number;
  reminderHourTo: number;
  requisitesText: string;
  legacyTemplateBefore: string;
  legacyTemplateDue: string;
  legacyTemplateOverdue: string;
  telegramRemindersEnabled: boolean;
  maskedTelegramToken: string | null;
}

interface StatusPayload {
  configured: boolean;
  connected: boolean;
  state: string;
  phone?: string;
  profileName?: string;
}

function formatDisplayPhone(digits?: string): string {
  if (!digits) return "";
  if (digits.length === 11 && digits.startsWith("7")) {
    return `+7 ${digits.slice(1, 4)} ${digits.slice(4, 7)}-${digits.slice(7, 9)}-${digits.slice(9)}`;
  }
  return `+${digits}`;
}

function formatPairingCode(code: string): string {
  const clean = code.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return clean.length === 8 ? `${clean.slice(0, 4)}-${clean.slice(4)}` : code;
}

export function WhatsappSettingsCard({
  action,
  evolutionConfigured,
  initialEnabled,
  initialProvider,
  initialUrl,
  hasToken,
  reminderDaysBefore,
  reminderOnDueDay,
  templateUpcoming,
  templateDueToday,
  templateOverdue,
  templateVarsHint,
  overdueReminderEveryDays,
  reminderHourFrom,
  reminderHourTo,
  requisitesText,
  legacyTemplateBefore,
  legacyTemplateDue,
  legacyTemplateOverdue,
  telegramRemindersEnabled,
  maskedTelegramToken,
}: Props) {
  const defaultProvider: WhatsappProviderCode =
    initialProvider === "NONE" && evolutionConfigured ? "EVOLUTION" : initialProvider;

  const [provider, setProvider] = useState<WhatsappProviderCode>(defaultProvider);
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  const [qrBase64, setQrBase64] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [pairingPhone, setPairingPhone] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [qrExpired, setQrExpired] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const [testPhone, setTestPhone] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pollStartedAtRef = useRef<number>(0);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    if (!evolutionConfigured) return null;
    setLoadingStatus(true);
    try {
      const res = await fetch("/api/settings/whatsapp/status", { cache: "no-store" });
      if (!res.ok) return null;
      const data = (await res.json()) as StatusPayload;
      setStatus(data);
      if (data.connected) {
        stopPolling();
        setQrBase64(null);
        setPairingCode(null);
        setQrExpired(false);
      }
      return data;
    } catch {
      return null;
    } finally {
      setLoadingStatus(false);
    }
  }, [evolutionConfigured, stopPolling]);

  useEffect(() => {
    if (provider === "EVOLUTION" && evolutionConfigured) {
      void fetchStatus();
    } else {
      stopPolling();
    }
    return () => stopPolling();
  }, [provider, evolutionConfigured, fetchStatus, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    pollStartedAtRef.current = Date.now();
    pollTimerRef.current = setInterval(() => {
      if (Date.now() - pollStartedAtRef.current > 120_000) {
        stopPolling();
        setQrExpired(true);
        return;
      }
      void fetchStatus();
    }, 3000);
  }, [fetchStatus, stopPolling]);

  async function handleConnect(phoneNumber?: string) {
    setConnecting(true);
    setFeedback(null);
    setQrExpired(false);
    try {
      const res = await fetch("/api/settings/whatsapp/connect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(phoneNumber ? { phoneNumber } : {}),
      });
      const data = (await res.json().catch(() => ({}))) as {
        connected?: boolean;
        qrBase64?: string | null;
        pairingCode?: string | null;
        phone?: string;
        profileName?: string;
        error?: string;
      };
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.error ?? "Не удалось получить код подключения" });
        return;
      }
      if (data.connected) {
        setStatus({
          configured: true,
          connected: true,
          state: "open",
          phone: data.phone,
          profileName: data.profileName,
        });
        setQrBase64(null);
        setPairingCode(null);
        setFeedback({ tone: "ok", text: "WhatsApp уже подключён" });
        return;
      }
      setQrBase64(data.qrBase64 ?? null);
      setPairingCode(data.pairingCode?.trim() || null);
      if (phoneNumber && !(data.pairingCode ?? "").trim()) {
        setFeedback({
          tone: "err",
          text: "Не удалось получить 8-значный код. Попробуйте ещё раз через несколько секунд или привяжите WhatsApp по QR-коду.",
        });
      }
      startPolling();
    } catch {
      setFeedback({ tone: "err", text: "Ошибка сети при подключении WhatsApp" });
    } finally {
      setConnecting(false);
    }
  }

  async function handleDisconnect() {
    setDisconnecting(true);
    setFeedback(null);
    stopPolling();
    try {
      const res = await fetch("/api/settings/whatsapp/disconnect", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.error ?? "Не удалось отключить WhatsApp" });
        return;
      }
      setStatus({ configured: true, connected: false, state: "not_created" });
      setQrBase64(null);
      setPairingCode(null);
      setFeedback({ tone: "ok", text: "WhatsApp отключён. Можно привязать другой номер." });
    } catch {
      setFeedback({ tone: "err", text: "Ошибка сети при отключении WhatsApp" });
    } finally {
      setDisconnecting(false);
    }
  }

  async function handleSendTest() {
    const phone = testPhone.trim();
    if (!phone) {
      setFeedback({ tone: "err", text: "Введите номер телефона для проверки" });
      return;
    }
    setSendingTest(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings/whatsapp/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setFeedback({ tone: "err", text: data.error ?? "Не удалось отправить тестовое сообщение" });
        return;
      }
      setFeedback({ tone: "ok", text: "Тестовое сообщение отправлено в WhatsApp" });
    } catch {
      setFeedback({ tone: "err", text: "Ошибка сети при отправке теста" });
    } finally {
      setSendingTest(false);
    }
  }


  const isEvolution = provider === "EVOLUTION";
  const isConnected = Boolean(status?.connected);
  const showExternalProviderDirect =
    !evolutionConfigured || initialProvider === "GREEN_API" || initialProvider === "WEBHOOK";

  const providerSelectorAndFields = (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="Провайдер шлюза" className={isEvolution || provider === "NONE" ? "sm:col-span-2" : ""}>
        <select
          name="reminderWhatsappProvider"
          value={provider}
          onChange={(e) => {
            setProvider(e.target.value as WhatsappProviderCode);
            setFeedback(null);
          }}
          className="input"
        >
          {evolutionConfigured && <option value="EVOLUTION">Встроенный WhatsApp (QR-код)</option>}
          <option value="GREEN_API">Green-API</option>
          <option value="WEBHOOK">Свой Webhook (HTTPS)</option>
          <option value="NONE">Не подключён</option>
        </select>
      </Field>

      {!isEvolution && provider !== "NONE" && (
        <>
          <Field label="URL шлюза (только https://)">
            <input
              name="reminderWhatsappUrl"
              type="url"
              defaultValue={initialUrl}
              placeholder="https://api.green-api.com/waInstance..."
              className="input"
            />
          </Field>
          <Field
            label={hasToken ? "Токен шлюза (сохранён)" : "Токен шлюза"}
            className="sm:col-span-2"
          >
            <input
              name="reminderWhatsappToken"
              type="password"
              autoComplete="new-password"
              placeholder={hasToken ? "Оставьте пустым, чтобы не менять токен" : "Вставьте секретный токен"}
              className="input"
            />
          </Field>
          {hasToken && (
            <label className="flex items-center gap-2 text-xs text-slate-600 sm:col-span-2 dark:text-slate-300">
              <input type="checkbox" name="clearWhatsappToken" />
              Удалить сохранённый токен
            </label>
          )}
        </>
      )}
    </div>
  );

  return (
    <Card
      title="Напоминания клиентам в WhatsApp"
      className="scroll-mt-20"
      actions={
        <>
          <span id="reminders" />
          <span id="whatsapp" />
        </>
      }
    >
      <p className="muted mb-4 text-sm">
        Вежливые халяльные напоминания клиентам о платежах через WhatsApp (230-ФЗ: не чаще 2 раз в сутки, с 10:00 до 18:00 МСК, без штрафов и пеней).
      </p>

      <form action={action} className="space-y-5">
        {/* Шаг 1 — Подключение WhatsApp */}
        <div className="space-y-3">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            1. Подключение WhatsApp
          </div>

          {isEvolution && evolutionConfigured && (
            <div className="space-y-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/25">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold text-[#0f241b] dark:text-white">Статус WhatsApp:</span>
                  {loadingStatus && !status ? (
                    <Badge tone="slate">Проверяем…</Badge>
                  ) : isConnected ? (
                    <Badge tone="green">
                      Подключён{status?.phone ? ` · ${formatDisplayPhone(status.phone)}` : ""}
                    </Badge>
                  ) : (
                    <Badge tone="slate">Не подключён</Badge>
                  )}
                </div>
                {status?.profileName && isConnected && (
                  <span className="muted text-xs">{status.profileName}</span>
                )}
              </div>

              {!isConnected ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleConnect()}
                      disabled={connecting}
                      className="btn"
                    >
                      {connecting ? "Загружаем QR-код…" : qrBase64 || qrExpired ? "Обновить QR-код" : "Показать QR-код"}
                    </button>
                  </div>

                  {qrBase64 && !qrExpired && (
                    <div className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
                      <div className="rounded-2xl border border-emerald-200/80 bg-white p-3 shadow-sm">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={qrBase64} alt="QR-код подключения WhatsApp" className="h-52 w-52 object-contain" />
                      </div>
                      <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                        <p className="font-semibold text-[#0f241b] dark:text-white">Как привязать телефон:</p>
                        <p>1. Откройте WhatsApp на рабочем телефоне.</p>
                        <p>2. Перейдите в <b>Связанные устройства → Привязать устройство</b>.</p>
                        <p>3. Наведите камеру на QR-код — статус обновится автоматически.</p>
                      </div>
                    </div>
                  )}

                  {qrExpired && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Время действия QR-кода истекло. Нажмите «Обновить QR-код», чтобы получить новый.
                    </p>
                  )}

                  <details className="rounded-xl border border-slate-200/80 bg-white/70 p-3 text-sm dark:border-slate-800 dark:bg-slate-900/40">
                    <summary className="cursor-pointer text-xs font-semibold text-[#148f47] dark:text-emerald-400">
                      Или привязать по номеру телефона (без второго экрана)
                    </summary>
                    <div className="mt-2.5 flex flex-wrap items-end gap-2">
                      <Field label="Номер рабочего WhatsApp" className="min-w-[200px] flex-1">
                        <input
                          type="tel"
                          value={pairingPhone}
                          onChange={(e) => setPairingPhone(e.target.value)}
                          placeholder="+7 999 123-45-67"
                          className="input"
                        />
                      </Field>
                      <button
                        type="button"
                        onClick={() => void handleConnect(pairingPhone)}
                        disabled={connecting || !pairingPhone.trim()}
                        className="btn-sec btn-sm"
                      >
                        Получить 8-значный код
                      </button>
                    </div>
                    {pairingCode && (
                      <div className="mt-3 rounded-xl bg-emerald-50 p-3 dark:bg-emerald-950/60">
                        <div className="muted text-xs">Введите этот код в WhatsApp (Связанные устройства → Связать по номеру телефона):</div>
                        <div className="mt-1 font-mono text-2xl font-bold tracking-widest text-[#0f241b] dark:text-white">
                          {formatPairingCode(pairingCode)}
                        </div>
                      </div>
                    )}
                  </details>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <Field label="Проверка отправки (номер получателя)" className="min-w-[200px] flex-1">
                      <input
                        type="tel"
                        value={testPhone}
                        onChange={(e) => setTestPhone(e.target.value)}
                        placeholder="+7 999 123-45-67"
                        className="input"
                      />
                    </Field>
                    <button
                      type="button"
                      onClick={() => void handleSendTest()}
                      disabled={sendingTest || !testPhone.trim()}
                      className="btn-sec btn-sm"
                    >
                      {sendingTest ? "Отправляем…" : "Отправить тест"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDisconnect()}
                      disabled={disconnecting}
                      className="btn-sec btn-sm text-rose-600 dark:text-rose-400"
                    >
                      {disconnecting ? "Отключаем…" : "Отключить WhatsApp"}
                    </button>
                  </div>
                </div>
              )}

              {feedback && (
                <p
                  className={
                    feedback.tone === "ok"
                      ? "text-xs font-medium text-[#148f47] dark:text-emerald-400"
                      : "text-xs font-medium text-rose-600 dark:text-rose-400"
                  }
                >
                  {feedback.text}
                </p>
              )}
            </div>
          )}

          {showExternalProviderDirect ? (
            providerSelectorAndFields
          ) : (
            <details className="rounded-xl border border-slate-100 p-3 text-sm dark:border-slate-800">
              <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-300">
                Другой провайдер: Green-API или Webhook
              </summary>
              <div className="mt-3">{providerSelectorAndFields}</div>
            </details>
          )}
        </div>

        {/* Шаг 2 — Расписание автонапоминаний */}
        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            2. Расписание автонапоминаний
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex items-center gap-2 text-sm font-medium sm:col-span-2">
              <input type="checkbox" name="reminderWhatsappEnabled" defaultChecked={initialEnabled} />
              Включить автонапоминания клиентам в WhatsApp
            </label>
            <Field label="За сколько дней напоминать (1–7)">
              <input
                name="reminderDaysBefore"
                type="number"
                min={1}
                max={7}
                defaultValue={reminderDaysBefore}
                className="input"
              />
            </Field>
            <div className="flex items-end pb-2">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="reminderOnDueDay" defaultChecked={reminderOnDueDay} />
                Напоминать в день платежа
              </label>
            </div>
          </div>
        </div>

        {/* Шаг 3 — Шаблоны сообщений клиентам */}
        <details className="rounded-xl border border-slate-100 p-3 text-sm dark:border-slate-800">
          <summary className="cursor-pointer font-medium">Шаблоны сообщений клиентам</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <Field label="Шаблон перед платежом" className="sm:col-span-2">
              <textarea
                name="reminderTemplateUpcoming"
                rows={2}
                defaultValue={templateUpcoming}
                className="input"
              />
            </Field>
            <Field label="Шаблон в день платежа" className="sm:col-span-2">
              <textarea
                name="reminderTemplateDueToday"
                rows={2}
                defaultValue={templateDueToday}
                className="input"
              />
            </Field>
            <Field label="Шаблон мягкого напоминания (при задержке)" className="sm:col-span-2">
              <textarea
                name="reminderTemplateOverdue"
                rows={2}
                defaultValue={templateOverdue}
                className="input"
              />
            </Field>
            <p className="muted text-xs sm:col-span-2">
              Доступные переменные: <code>{templateVarsHint}</code>. Рекомендуем сохранять вежливый, уважительный тон без угроз и упоминания пеней.
            </p>
            <Field label="О задержке — не чаще раза в N дней">
              <input
                name="everyDays"
                type="number"
                min={1}
                defaultValue={overdueReminderEveryDays}
                className="input"
              />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="С (час МСК)">
                <input name="hourFrom" type="number" min={8} max={21} defaultValue={reminderHourFrom} className="input" />
              </Field>
              <Field label="До (час МСК)">
                <input name="hourTo" type="number" min={9} max={22} defaultValue={reminderHourTo} className="input" />
              </Field>
            </div>
            <Field label="Реквизиты для оплаты (разделяйте строкой ---)" className="sm:col-span-2">
              <textarea name="requisites" rows={3} defaultValue={requisitesText} className="input" />
            </Field>
            <input type="hidden" name="templateBefore" value={legacyTemplateBefore} />
            <input type="hidden" name="templateDue" value={legacyTemplateDue} />
            <input type="hidden" name="templateOverdue" value={legacyTemplateOverdue} />
          </div>
        </details>

        {/* Дополнительно: напоминания клиентам через Telegram-бота (необязательно) */}
        <details className="rounded-xl border border-slate-100 p-3 text-sm dark:border-slate-800">
          <summary className="cursor-pointer text-xs font-medium text-slate-600 dark:text-slate-300">
            Дополнительно: напоминания клиентам через Telegram-бота (необязательно)
          </summary>
          <div className="mt-3 grid gap-3">
            <p className="muted text-xs">
              Для резервного копирования базы себе в Telegram используется отдельный раздел «Резервное копирование базы в Telegram» во вкладке «Безопасность». Этот блок нужен только если вы хотите дублировать напоминания клиентам в Telegram.
            </p>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="enabled" defaultChecked={telegramRemindersEnabled} />
              Включить автонапоминания клиентам в Telegram
            </label>
            <Field
              label={
                maskedTelegramToken
                  ? "Telegram Bot Token компании (сохранён: " + maskedTelegramToken + ")"
                  : "Telegram Bot Token компании (необязательно)"
              }
            >
              <input
                name="reminderTelegramToken"
                type="password"
                autoComplete="new-password"
                placeholder={
                  maskedTelegramToken
                    ? "Оставьте пустым, чтобы сохранить текущий токен"
                    : "Вставьте токен от @BotFather, например 123456789:AA..."
                }
                className="input"
              />
              {maskedTelegramToken && (
                <label className="mt-1.5 flex items-center gap-2 text-xs text-slate-500">
                  <input type="checkbox" name="clearTelegramToken" />
                  Удалить сохранённый токен бота
                </label>
              )}
            </Field>
          </div>
        </details>

        <div className="flex flex-wrap items-center gap-3 pt-1">
          <SubmitButton>Сохранить настройки напоминаний</SubmitButton>
          <Link href="/reminders" className="btn-sec btn-sm">
            Перейти к напоминаниям
          </Link>
        </div>
      </form>
    </Card>
  );
}
