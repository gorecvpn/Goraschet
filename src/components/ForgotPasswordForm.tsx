"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";

interface RequestState {
  checked: boolean;
  canUseTelegram: boolean;
  telegramSent: boolean;
  hasRecoveryCodes: boolean;
  message: string;
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const [identifier, setIdentifier] = useState("");
  const [step, setStep] = useState<RequestState | null>(null);
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkOrSend = async (sendTelegram: boolean) => {
    setError(null);
    if (!identifier.trim()) {
      setError("Введите e-mail или телефон аккаунта");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier: identifier.trim(), sendTelegram }),
      });
      const data = (await res.json()) as Partial<RequestState> & { error?: string; telegramError?: string };
      if (!res.ok) {
        setError(data.error ?? "Не удалось обработать запрос");
        return;
      }
      if (data.telegramError) {
        setError("Не удалось отправить код в Telegram: " + data.telegramError);
      }
      setStep({
        checked: true,
        canUseTelegram: Boolean(data.canUseTelegram),
        telegramSent: Boolean(data.telegramSent),
        hasRecoveryCodes: Boolean(data.hasRecoveryCodes),
        message: data.message ?? "",
      });
    } finally {
      setLoading(false);
    }
  };

  const confirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (newPassword.length < 8) {
      setError("Новый пароль должен быть не короче 8 символов");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Пароли не совпадают");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/auth/forgot-password/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          identifier: identifier.trim(),
          code: code.trim(),
          newPassword,
        }),
      });
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setError(data.error ?? "Не удалось сбросить пароль");
        return;
      }
      router.push("/login?ok=" + encodeURIComponent("Пароль успешно обновлён. Войдите с новым паролем."));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {!step ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void checkOrSend(false);
          }}
          className="space-y-4"
        >
          <label className="block">
            <span className="label">E-mail или телефон</span>
            <input
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
              autoComplete="username"
              placeholder="name@company.ru или +7 928 000-00-00"
              className="input"
            />
          </label>
          <button type="submit" disabled={loading} className="btn w-full py-3 text-sm">
            {loading ? "Проверка…" : "Продолжить"}
          </button>
        </form>
      ) : (
        <form onSubmit={confirmReset} className="space-y-4">
          <div className="rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4f8f5] px-4 py-3 text-sm text-[#0d2118] dark:border-emerald-400/15 dark:bg-[#0d1d16] dark:text-emerald-100">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">{identifier}</span>
              <button
                type="button"
                onClick={() => {
                  setStep(null);
                  setCode("");
                  setError(null);
                }}
                className="text-xs font-medium text-[#148f47] hover:underline dark:text-emerald-300"
              >
                Изменить
              </button>
            </div>
            {step.message && <p className="muted mt-1 text-xs">{step.message}</p>}
            {step.canUseTelegram && (
              <div className="mt-2.5">
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => checkOrSend(true)}
                  className="btn-sec btn-sm"
                >
                  {step.telegramSent ? "Отправить код в Telegram ещё раз" : "Отправить 6-значный код в Telegram"}
                </button>
              </div>
            )}
          </div>

          <label className="block">
            <span className="label">Код из Telegram или одноразовый код восстановления</span>
            <input
              value={code}
              onChange={(e) => setCode(e.target.value)}
              required
              placeholder="Например: 123456 или AB3K-9M4P"
              className="input font-mono uppercase tracking-wider"
            />
          </label>
          <label className="block">
            <span className="label">Новый пароль (от 8 символов)</span>
            <input
              type="password"
              minLength={8}
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
              className="input"
            />
          </label>
          <label className="block">
            <span className="label">Повторите новый пароль</span>
            <input
              type="password"
              minLength={8}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
              className="input"
            />
          </label>
          <button type="submit" disabled={loading} className="btn w-full py-3 text-sm">
            {loading ? "Сохранение…" : "Установить новый пароль"}
          </button>
        </form>
      )}

      <p className="muted pt-1 text-center text-xs">
        Если вы сотрудник и коды восстановления не настроены, владелец компании может задать новый пароль в разделе «Сотрудники».
      </p>
      <p className="text-center text-sm">
        <Link href="/login" className="link">← Вернуться ко входу</Link>
      </p>
    </div>
  );
}
