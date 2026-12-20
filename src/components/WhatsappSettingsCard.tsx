"use client";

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

  return (
    <Card title="Автонапоминания в WhatsApp (230-ФЗ)" className="scroll-mt-20" actions={<span id="whatsapp" />}>
      <p className="muted mb-3 text-sm">
        Подключите WhatsApp компании напрямую по QR-коду (без токенов и сторонних сервисов) или через Green-API / свой HTTPS Webhook.
        Для напоминаний о просрочке автоматически соблюдается 230-ФЗ: не чаще 2 раз в сутки и строго с 10:00 до 18:00 МСК.
      </p>

      <form action={action} className="grid gap-3 sm:grid-cols-2">
        <label className="flex items-center gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="reminderWhatsappEnabled" defaultChecked={initialEnabled} />
          Включить автонапоминания в WhatsApp
        </label>

        <Field label="Провайдер шлюза" className={isEvolution ? "sm:col-span-2" : ""}>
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

        {isEvolution && evolutionConfigured && (
          <div className="space-y-3 rounded-2xl border border-emerald-200/70 bg-emerald-50/40 p-4 sm:col-span-2 dark:border-emerald-900/60 dark:bg-emerald-950/25">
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

        {!isEvolution && (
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

        <div className="sm:col-span-2">
          <SubmitButton>Сохранить WhatsApp</SubmitButton>
        </div>
      </form>
    </Card>
  );
}
