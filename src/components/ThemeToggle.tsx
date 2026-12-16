"use client";
import { useEffect, useState } from "react";

type Mode = "light" | "dark" | "system";

function apply(mode: Mode) {
  const dark = mode === "dark" || (mode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function ThemeToggle() {
  const [mode, setMode] = useState<Mode>("system");
  useEffect(() => {
    setMode((localStorage.getItem("theme") as Mode) || "system");
  }, []);
  const next = () => {
    const m: Mode = mode === "system" ? "light" : mode === "light" ? "dark" : "system";
    localStorage.setItem("theme", m);
    setMode(m);
    apply(m);
  };
  const label = mode === "dark" ? "Тёмная" : mode === "light" ? "Светлая" : "Как в системе";
  return (
    <button type="button" onClick={next} className="btn-sec btn-sm" title="Сменить тему">
      {mode === "dark" ? "☾" : mode === "light" ? "☀" : "◐"} {label}
    </button>
  );
}

/** Скрипт без мигания: применяет тему до отрисовки. */
export const themeScript = "try{var m=localStorage.getItem('theme')||'system';if(m==='dark'||(m==='system'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}";
