"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Card, Field } from "@/components/ui";
import { isInstalledPwa } from "@/lib/offlineSyncPure";
import { playSuccessSound } from "@/lib/pwaFeedback";
import {
  clearPwaLockConfig,
  createPinConfig,
  enrollBiometric,
  isBiometricAvailable,
  isValidPin,
  loadPwaLockConfig,
  markSessionUnlocked,
  PWA_LOCK_DEFAULT_TIMEOUT_MS,
  PWA_LOCK_TIMEOUT_5M_MS,
  savePwaLockConfig,
  triggerLockNow,
  verifyPinAgainstConfig,
  type PwaLockConfig,
} from "@/lib/pwaLock";

export function BiometricLockCard({ userEmail }: { userEmail: string }) {
  const [isPwa, setIsPwa] = useState(false);
  const [config, setConfig] = useState<PwaLockConfig | null>(null);
  const [bioAvailable, setBioAvailable] = useState(false);

  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [disablePin, setDisablePin] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const refresh = useCallback(async () => {
    const pwa = isInstalledPwa();
    setIsPwa(pwa);
    setConfig(loadPwaLockConfig());
    if (pwa) {
      setBioAvailable(await isBiometricAvailable());
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const handleEnablePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    if (!isValidPin(newPin)) {
      setMessage({ tone: "err", text: "ПИН-код должен состоять ровно из 4 цифр." });
      return;
    }
    if (newPin !== confirmPin) {
      setMessage({ tone: "err", text: "ПИН-коды не совпадают." });
      return;
    }
    setBusy(true);
    try {
      const cfg = await createPinConfig(newPin);
      savePwaLockConfig(cfg);
      markSessionUnlocked();
      setConfig(cfg);
      setNewPin("");
      setConfirmPin("");
      playSuccessSound();
      setMessage({ tone: "ok", text: "Защита по ПИН-коду включена. Теперь можно подключить Face ID / отпечаток." });
    } catch (err) {
      setMessage({ tone: "err", text: err instanceof Error ? err.message : "Ошибка сохранения ПИН-кода" });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBiometric = async () => {
    if (!config || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      if (config.biometricEnabled) {
        const updated: PwaLockConfig = { ...config, biometricEnabled: false, credentialId: null };
        savePwaLockConfig(updated);
        setConfig(updated);
        setMessage({ tone: "ok", text: "Вход по Face ID / отпечатку отключён. Остаётся вход по ПИН-коду." });
      } else {
        const credId = await enrollBiometric(userEmail);
        const updated: PwaLockConfig = { ...config, biometricEnabled: true, credentialId: credId };
        savePwaLockConfig(updated);
        setConfig(updated);
        playSuccessSound();
        setMessage({ tone: "ok", text: "Face ID / отпечаток подключён! Работает даже без интернета." });
      }
    } catch (err) {
      setMessage({
        tone: "err",
        text: err instanceof Error ? err.message : "Не удалось подключить биометрию",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!config || busy) return;
    setMessage(null);
    if (!isValidPin(disablePin)) {
      setMessage({ tone: "err", text: "Введите текущий 4-значный ПИН-код." });
      return;
    }
    setBusy(true);
    try {
      const ok = await verifyPinAgainstConfig(disablePin, config);
      if (!ok) {
        setMessage({ tone: "err", text: "Неверный текущий ПИН-код." });
        return;
      }
      clearPwaLockConfig();
      setConfig(null);
      setDisablePin("");
      setMessage({ tone: "ok", text: "Защита приложения отключена." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card
      title="Вход по Face ID / отпечатку и ПИН-коду"
      actions={
        config?.enabled ? (
          <Badge tone="green">{config.biometricEnabled ? "Биометрия + ПИН" : "ПИН-код"}</Badge>
        ) : (
          <Badge tone="slate">Отключена</Badge>
        )
      }
    >
      <p className="muted mb-3 text-sm">
        Быстрая разблокировка установленного приложения ГораСчёт по Face ID, отпечатку пальца или 4-значному ПИН-коду. Автоблокировка срабатывает при каждом открытии приложения (или через 5 минут в фоне), работает онлайн и в авиарежиме.
      </p>

      {!isPwa ? (
        <div className="rounded-2xl border border-[#0f2d1e]/[0.08] bg-[#f4f8f5] p-3 text-xs text-[#3b5548] dark:border-emerald-400/15 dark:bg-emerald-950/30 dark:text-emerald-200/80">
          Защита по Face ID, отпечатку и ПИН-коду активируется только внутри установленного приложения ГораСчёт (PWA). Добавьте сайт на экран «Домой» и откройте настройки оттуда.
        </div>
      ) : !config?.enabled ? (
        <form onSubmit={(e) => void handleEnablePin(e)} className="grid max-w-sm gap-3">
          <Field label="Придумайте 4-значный ПИН-код">
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              required
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              className="input tracking-[0.4em]"
            />
          </Field>
          <Field label="Повторите ПИН-код">
            <input
              type="password"
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              required
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
              placeholder="••••"
              className="input tracking-[0.4em]"
            />
          </Field>
          <div>
            <button type="submit" disabled={busy} className="btn btn-sm">
              {busy ? "Сохранение…" : "Включить защиту"}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {bioAvailable && (
              <button type="button" disabled={busy} onClick={() => void handleToggleBiometric()} className="btn btn-sm">
                {config.biometricEnabled ? "Отключить Face ID / отпечаток" : "Подключить Face ID / отпечаток"}
              </button>
            )}
            <button type="button" onClick={() => triggerLockNow()} className="btn-sec btn-sm">
              Заблокировать сейчас
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="label">Когда запрашивать Face ID / ПИН-код</div>
            <div className="inline-flex rounded-full bg-[#e6f3ec] p-1 text-xs dark:bg-emerald-950/70">
              <button
                type="button"
                onClick={() => {
                  const updated: PwaLockConfig = { ...config, timeoutMs: PWA_LOCK_DEFAULT_TIMEOUT_MS };
                  savePwaLockConfig(updated);
                  setConfig(updated);
                  setMessage({ tone: "ok", text: "Блокировка будет срабатывать при каждом открытии." });
                }}
                className={
                  "rounded-full px-3 py-1.5 font-medium transition " +
                  (config.timeoutMs === 0
                    ? "bg-white text-[#0d2118] shadow-sm dark:bg-emerald-900/80 dark:text-white"
                    : "text-[#567164] dark:text-emerald-200/70")
                }
              >
                При каждом открытии
              </button>
              <button
                type="button"
                onClick={() => {
                  const updated: PwaLockConfig = { ...config, timeoutMs: PWA_LOCK_TIMEOUT_5M_MS };
                  savePwaLockConfig(updated);
                  setConfig(updated);
                  setMessage({ tone: "ok", text: "Блокировка будет срабатывать через 5 минут в фоне." });
                }}
                className={
                  "rounded-full px-3 py-1.5 font-medium transition " +
                  (config.timeoutMs > 0
                    ? "bg-white text-[#0d2118] shadow-sm dark:bg-emerald-900/80 dark:text-white"
                    : "text-[#567164] dark:text-emerald-200/70")
                }
              >
                Через 5 минут
              </button>
            </div>
          </div>

          <form onSubmit={(e) => void handleDisable(e)} className="flex max-w-sm flex-wrap items-end gap-2 pt-2 border-t border-[#0f2d1e]/[0.07] dark:border-emerald-400/10">
            <Field label="Текущий ПИН-код для отключения" className="flex-1 min-w-[160px]">
              <input
                type="password"
                inputMode="numeric"
                pattern="\d{4}"
                maxLength={4}
                required
                value={disablePin}
                onChange={(e) => setDisablePin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                placeholder="••••"
                className="input tracking-[0.4em]"
              />
            </Field>
            <button type="submit" disabled={busy} className="btn-danger btn-sm">
              Отключить защиту
            </button>
          </form>
        </div>
      )}

      {message && (
        <p
          className={
            "mt-3 text-xs font-medium " +
            (message.tone === "ok" ? "text-emerald-700 dark:text-emerald-300" : "text-rose-600 dark:text-rose-400")
          }
        >
          {message.text}
        </p>
      )}
    </Card>
  );
}
