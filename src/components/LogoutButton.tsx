"use client";

import { logoutAction } from "@/app/(auth)/actions";
import { clearOfflineData } from "@/lib/offlineDb";
import { clearPwaLockConfig } from "@/lib/pwaLock";
import { clearAppBadgeSafe } from "@/lib/pwaFeedback";

export function LogoutButton() {
  async function handleAction() {
    await clearOfflineData().catch(() => {});
    clearPwaLockConfig();
    await clearAppBadgeSafe();
    try {
      if ("serviceWorker" in navigator) {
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
      }
    } catch {
      // ignore push unsubscribe errors on logout
    }
    await logoutAction();
  }

  return (
    <form action={handleAction}>
      <button type="submit" className="btn-sec btn-sm rounded-full">
        Выйти
      </button>
    </form>
  );
}
