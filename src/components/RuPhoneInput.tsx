"use client";
import { useState } from "react";

function extractTenDigits(raw: string): string {
  let d = raw.replace(/\D/g, "");
  if (d.length >= 11 && (d.startsWith("7") || d.startsWith("8"))) {
    d = d.slice(1);
  }
  return d.slice(0, 10);
}

function formatTail(ten: string): string {
  if (!ten) return "";
  let out = "";
  if (ten.length > 0) out += "(" + ten.slice(0, 3);
  if (ten.length >= 3) out += ") ";
  if (ten.length > 3) out += ten.slice(3, 6);
  if (ten.length > 6) out += "-" + ten.slice(6, 8);
  if (ten.length > 8) out += "-" + ten.slice(8, 10);
  return out;
}

export function RuPhoneInput({
  name = "phone",
  defaultValue = "",
  value,
  onChange,
  required = true,
  disabled = false,
  autoFocus = false,
}: {
  name?: string;
  defaultValue?: string;
  value?: string;
  onChange?: (normalized: string) => void;
  required?: boolean;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  const [internalTen, setInternalTen] = useState(() => extractTenDigits(defaultValue));
  const ten = value !== undefined ? extractTenDigits(value) : internalTen;
  const normalized = ten.length > 0 ? "7" + ten : "";

  function update(raw: string) {
    const nextTen = extractTenDigits(raw);
    if (value === undefined) setInternalTen(nextTen);
    onChange?.(nextTen.length > 0 ? "7" + nextTen : "");
  }

  return (
    <div className="relative flex items-center">
      <div className="pointer-events-none absolute left-3.5 flex items-center gap-1.5 select-none text-sm font-semibold text-[#0d2118] dark:text-white">
        <span aria-hidden>🇷🇺</span>
        <span>+7</span>
      </div>
      <input
        type="tel"
        inputMode="numeric"
        autoComplete="tel"
        autoFocus={autoFocus}
        disabled={disabled}
        required={required}
        placeholder="(999) 123-45-67"
        value={formatTail(ten)}
        onChange={(e) => update(e.target.value)}
        className="input pl-16 pr-10 tabular-nums"
      />
      {ten.length > 0 && !disabled && (
        <button
          type="button"
          onClick={() => update("")}
          aria-label="Очистить номер"
          className="absolute right-2.5 flex h-7 w-7 items-center justify-center rounded-full text-sm text-[#567164] transition hover:bg-emerald-500/10 hover:text-[#0d2118] dark:text-emerald-200/70 dark:hover:text-white"
        >
          ×
        </button>
      )}
      <input type="hidden" name={name} value={normalized} />
    </div>
  );
}
