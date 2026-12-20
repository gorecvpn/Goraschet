"use client";
import { useEffect } from "react";
import { isInstalledPwa } from "@/lib/offlineSyncPure";

export function SwRegister() {
  useEffect(() => {
    if (!isInstalledPwa()) return;
    if ("serviceWorker" in navigator && process.env.NODE_ENV === "production") {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);
  return null;
}
