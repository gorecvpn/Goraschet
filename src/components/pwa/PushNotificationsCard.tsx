"use client";

import { useCallback, useEffect, useState } from "react";
import { Badge, Card } from "@/components/ui";
import { isInstalledPwa } from "@/lib/offlineSyncPure";

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function isIosDevice(): boolean {
  if (typeof navigator === "undefined") return false;
  return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}

type PushStatus =
  | "loading"
  | "ios_browser"
  | "unsupported"
  | "unconfigured"
  | "denied"
  | "disabled"
  | "enabled";

export function PushNotificationsCard() {
  const [status, setStatus] = useState<PushStatus>("loading");
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "err"; text: string } | null>(null);

  const checkState = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (isIosDevice() && !isInstalledPwa()) {
      setStatus("ios_browser");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) {
      setStatus("unsupported");
      return;
    }

    try {
      const res = await fetch("/api/push/vapid-key", { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        setStatus("unconfigured");
        return;
      }
      const data = (await res.json()) as { enabled?: boolean; publicKey?: string | null };
      if (!data.enabled || !data.publicKey) {
        setStatus("unconfigured");
        return;
      }
      setPublicKey(data.publicKey);
    } catch {
      setStatus("unconfigured");
      return;
    }

    if (Notification.permission === "denied") {
      setStatus("denied");
      return;
    }

    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      setStatus(sub ? "enabled" : "disabled");
    } catch {
      setStatus("disabled");
    }
  }, []);

  useEffect(() => {
    void checkState();
  }, [checkState]);

  const handleEnable = async () => {
    if (!publicKey || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setStatus(perm === "denied" ? "denied" : "disabled");
        setMessage({ tone: "err", text: "Разрешение на уведомления не выдано." });
        return;
      }

      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg) {
        reg = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      }
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) {
        throw new Error("Не удалось получить ключи подписки устройства");
      }

      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: { p256dh: json.keys.p256dh, auth: json.keys.auth },
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(err.error || "Не удалось сохранить подписку на сервере");
      }

      setStatus("enabled");
      setMessage({ tone: "ok", text: "Push-уведомления включены на этом устройстве." });
    } catch (err) {
      setMessage({
        tone: "err",
        text: err instanceof Error ? err.message : "Ошибка включения уведомлений",
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager?.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          credentials: "same-origin",
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setStatus("disabled");
      setMessage({ tone: "ok", text: "Push-уведомления отключены на этом устройстве." });
    } finally {
      setBusy(false);
    }
  };

  const handleTest = async () => {
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST", credentials: "same-origin" });
      const data = (await res.json().catch(() => ({}))) as { sent?: number; failed?: number; error?: string };
      if (!res.ok) {
        setMessage({ tone: "err", text: data.error || "Не удалось отправить тест" });
      } else if ((data.sent ?? 0) > 0) {
        setMessage({ tone: "ok", text: "Тестовое уведомление отправлено! Проверьте шторку телефона." });
      } else {
        setMessage({ tone: "err", text: "Нет активных подписок. Попробуйте выключить и снова включить уведомления." });
      }
    } finally {
      setBusy(false);
    }
  };

  const badge =
    status === "enabled" ? (
      <Badge tone="green">Включены</Badge>
    ) : status === "unsupported" || status === "unconfigured" ? (
      <Badge tone="slate">Не поддерживаются</Badge>
    ) : status === "denied" ? (
      <Badge tone="red">Заблокированы</Badge>
    ) : status === "loading" ? (
      <Badge tone="slate">Проверка…</Badge>
    ) : (
      <Badge tone="slate">Отключены</Badge>
    );

  return (
    <Card title="Push-уведомления на телефон" actions={badge}>
      <p className="muted mb-3 text-sm">
        Напоминания о сегодняшних и просроченных оплатах приходят прямо на экран телефона — даже когда приложение ГораСчёт закрыто.
      </p>

      {status === "ios_browser" && (
        <div className="rounded-2xl border border-amber-300/60 bg-amber-50/80 p-3 text-xs text-amber-900 dark:border-amber-400/25 dark:bg-amber-950/40 dark:text-amber-200">
          На iPhone сначала добавьте ГораСчёт на экран «Домой» (Поделиться → На экран «Домой»), затем включите push-уведомления в приложении.
        </div>
      )}

      {status === "unsupported" && (
        <p className="muted text-xs">
          Этот браузер не поддерживает Web Push. Используйте Chrome на Android или установленное приложение на iPhone (iOS 16.4+).
        </p>
      )}

      {status === "unconfigured" && (
        <p className="muted text-xs">
          Push-уведомления временно не настроены на сервере.
        </p>
      )}

      {status === "denied" && (
        <p className="text-xs text-rose-600 dark:text-rose-400">
          Уведомления запрещены в настройках браузера или телефона. Разрешите их для goraschet.ru и обновите страницу.
        </p>
      )}

      {(status === "disabled" || status === "enabled") && (
        <div className="flex flex-wrap gap-2">
          {status === "disabled" ? (
            <button type="button" disabled={busy} onClick={() => void handleEnable()} className="btn btn-sm">
              {busy ? "Подключение…" : "Включить уведомления"}
            </button>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => void handleTest()} className="btn btn-sm">
                {busy ? "Отправка…" : "Отправить тест"}
              </button>
              <button type="button" disabled={busy} onClick={() => void handleDisable()} className="btn-sec btn-sm">
                Отключить
              </button>
            </>
          )}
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
