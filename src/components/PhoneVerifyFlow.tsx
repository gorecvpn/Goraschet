"use client";
import { useEffect, useState } from "react";
import { RuPhoneInput } from "./RuPhoneInput";
import { SubmitButton } from "./SubmitButton";

interface StartResponse {
  verificationId: string;
  phone: string;
  callPhone: string;
  callPhonePretty: string;
  isMock: boolean;
  expiresAt: string;
  error?: string;
}

export function PhoneVerifyFlow({
  purpose,
  action,
}: {
  purpose: "REGISTER" | "RESET_PIN";
  action: (formData: FormData) => Promise<void>;
}) {
  const [phone, setPhone] = useState("");
  const [step, setStep] = useState<"PHONE" | "CALL" | "SET_PIN">("PHONE");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [check, setCheck] = useState<StartResponse | null>(null);
  const [pin, setPin] = useState("");
  const [pin2, setPin2] = useState("");

  async function startCall() {
    setError(null);
    if (!/^79\d{9}$/.test(phone)) {
      setError("Введите корректный российский номер (+7 9XX XXX-XX-XX)");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch("/api/p2p/callcheck/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, purpose }),
      });
      const data = (await res.json()) as StartResponse;
      if (!res.ok) {
        setError(data.error || "Не удалось начать проверку номера");
        return;
      }
      setCheck(data);
      setStep("CALL");
    } catch {
      setError("Ошибка сети. Попробуйте ещё раз.");
    } finally {
      setLoading(false);
    }
  }

  async function confirmMock() {
    if (!check) return;
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/p2p/callcheck/mock-confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ verificationId: check.verificationId }),
      });
      const data = (await res.json()) as { status?: string; error?: string };
      if (!res.ok) {
        setError(data.error || "Не удалось подтвердить тестовый звонок");
        return;
      }
      if (data.status === "VERIFIED") setStep("SET_PIN");
    } catch {
      setError("Ошибка сети");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    if (step !== "CALL" || !check || check.isMock) return;
    let active = true;
    const poll = async () => {
      try {
        const res = await fetch("/api/p2p/callcheck/status?id=" + encodeURIComponent(check.verificationId));
        const data = (await res.json()) as { status?: string };
        if (!active) return;
        if (data.status === "VERIFIED") {
          setStep("SET_PIN");
        } else if (data.status === "EXPIRED") {
          setError("Время ожидания звонка истекло. Запросите новый номер.");
          setStep("PHONE");
        }
      } catch {
        // ignore transient network glitches
      }
    };
    const timer = setInterval(poll, 3000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [step, check]);

  return (
    <div className="space-y-4">
      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-medium text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/50 dark:text-rose-200">
          {error}
        </div>
      )}

      {step === "PHONE" && (
        <div className="space-y-4">
          <label className="block">
            <span className="label">Номер телефона</span>
            <RuPhoneInput value={phone} onChange={setPhone} autoFocus />
          </label>
          <p className="muted text-xs leading-relaxed">
            Для подтверждения номера нужно сделать бесплатный звонок на номер 8-800 (вызов сбрасывается автоматически, деньги не списываются).
          </p>
          <button type="button" onClick={startCall} disabled={loading} className="btn w-full py-3 text-sm">
            {loading ? "Запрашиваем номер..." : "Получить номер для звонка"}
          </button>
        </div>
      )}

      {step === "CALL" && check && (
        <div className="space-y-4">
          {check.isMock ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/40 dark:text-amber-200">
              <div className="font-bold">Тестовый режим (ключ SMSRU_API_ID не задан)</div>
              <p className="mt-1 text-xs leading-relaxed opacity-90">
                После добавления ключа <code className="font-mono">SMSRU_API_ID</code> в настройки сервера здесь автоматически появится реальный бесплатный номер 8-800 от SMS.RU. Сейчас можно подтвердить звонок в один клик.
              </p>
              <button
                type="button"
                onClick={confirmMock}
                disabled={loading}
                className="btn mt-4 w-full py-3 text-sm"
              >
                {loading ? "Подтверждаем..." : "Подтвердить тестовый звонок"}
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-center dark:border-emerald-800/50 dark:bg-emerald-950/40">
              <div className="muted text-xs font-semibold uppercase tracking-wider">Позвоните бесплатно с вашего номера</div>
              <a
                href={"tel:" + check.callPhone}
                className="mt-2 block text-2xl font-extrabold tracking-tight text-[#138a40] tabular-nums dark:text-emerald-300"
              >
                {check.callPhonePretty}
              </a>
              <p className="muted mt-2 text-xs">
                Как только вы дозвонитесь, страница автоматически перейдёт к установке 6-значного PIN-кода.
              </p>
              <a href={"tel:" + check.callPhone} className="btn mt-4 w-full py-3 text-sm">
                Позвонить сейчас
              </a>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setStep("PHONE");
              setCheck(null);
            }}
            className="btn-sec w-full py-2.5 text-xs"
          >
            Изменить номер телефона
          </button>
        </div>
      )}

      {step === "SET_PIN" && check && (
        <form
          action={action}
          onSubmit={(e) => {
            if (!/^\d{6}$/.test(pin)) {
              e.preventDefault();
              setError("PIN-код должен состоять ровно из 6 цифр");
              return;
            }
            if (pin !== pin2) {
              e.preventDefault();
              setError("PIN-коды не совпадают");
            }
          }}
          className="space-y-4"
        >
          <div className="rounded-2xl bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
            ✓ Номер подтверждён. Придумайте 6-значный PIN для быстрого входа.
          </div>
          <input type="hidden" name="verificationId" value={check.verificationId} />

          {purpose === "REGISTER" && (
            <>
              <label className="block">
                <span className="label">Ваше ФИО</span>
                <input name="fullName" required placeholder="Например, Магомедов Ислам" className="input" />
              </label>
              <label className="block">
                <span className="label">Город</span>
                <input name="city" required placeholder="Например, Махачкала" className="input" />
              </label>
            </>
          )}

          <label className="block">
            <span className="label">Придумайте 6-значный PIN</span>
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoComplete="new-password"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              className="input text-center text-lg tracking-[0.4em] tabular-nums"
            />
          </label>
          <label className="block">
            <span className="label">Повторите PIN</span>
            <input
              name="pinConfirm"
              type="password"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoComplete="new-password"
              value={pin2}
              onChange={(e) => setPin2(e.target.value.replace(/\D/g, "").slice(0, 6))}
              placeholder="••••••"
              className="input text-center text-lg tracking-[0.4em] tabular-nums"
            />
          </label>

          <SubmitButton className="btn w-full py-3 text-sm">
            {purpose === "REGISTER" ? "Создать кабинет и получить 7-значный ID" : "Сохранить новый PIN и войти"}
          </SubmitButton>
        </form>
      )}
    </div>
  );
}
