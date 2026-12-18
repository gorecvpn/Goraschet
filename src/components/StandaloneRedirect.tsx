"use client";

import { useEffect } from "react";

/** Если главная открыта из установленного приложения (PWA) — сразу в кабинет. */
export function StandaloneRedirect() {
  useEffect(() => {
    const standalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    if (standalone) window.location.replace("/dashboard");
  }, []);
  return null;
}
