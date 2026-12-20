"use client";

import { logoutAction } from "@/app/(auth)/actions";
import { clearOfflineData } from "@/lib/offlineDb";

export function LogoutButton() {
  async function handleAction() {
    await clearOfflineData().catch(() => {});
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
