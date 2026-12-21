"use client";

import { useRef, useState } from "react";
import { parseRussianPassportText, type ParsedRussianPassport } from "@/lib/passportOcr";

const MAX_BYTES = 8 * 1024 * 1024;
const TESSERACT_CDN_URL = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";

interface TesseractGlobal {
  recognize: (
    image: File | Blob | string,
    langs: string
  ) => Promise<{ data?: { text?: string } }>;
}

let tesseractLoader: Promise<TesseractGlobal> | null = null;

function loadTesseractInBrowser(): Promise<TesseractGlobal> {
  const w = window as unknown as { Tesseract?: TesseractGlobal };
  if (w.Tesseract) return Promise.resolve(w.Tesseract);
  if (tesseractLoader) return tesseractLoader;

  tesseractLoader = new Promise<TesseractGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = TESSERACT_CDN_URL;
    script.async = true;
    script.onload = () => {
      if (w.Tesseract) resolve(w.Tesseract);
      else reject(new Error("OCR-движок не инициализировался"));
    };
    script.onerror = () => {
      tesseractLoader = null;
      reject(new Error("Не удалось загрузить локальный OCR-движок"));
    };
    document.head.appendChild(script);
  });

  return tesseractLoader;
}

function applyParsedToForm(btnEl: HTMLElement | null, parsed: ParsedRussianPassport): number {
  const form = btnEl?.closest("form");
  if (!form) return 0;
  let filled = 0;

  const setField = (name: string, value: string | null) => {
    if (!value) return;
    const el = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
    if (!el) return;
    el.value = value;
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    filled++;
  };

  setField("fullName", parsed.fullName);
  setField("passport", parsed.passport);
  setField("birthDate", parsed.birthDate);
  setField("address", parsed.address);
  return filled;
}

const OFFLINE_HINT = "Распознавание паспорта доступно при подключении к интернету";

export function PassportScanButton({
  offline = false,
  compact = false,
  onParsed,
}: {
  offline?: boolean;
  compact?: boolean;
  onParsed?: (parsed: ParsedRussianPassport) => number | void;
} = {}) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<{ kind: "ok" | "err" | "info"; text: string } | null>(null);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    if (file.size > MAX_BYTES) {
      setStatus({ kind: "err", text: "Фото слишком большое (максимум 8 МБ)." });
      return;
    }

    setBusy(true);
    setStatus({ kind: "info", text: "Распознаём паспорт…" });

    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/clients/passport-ocr", {
        method: "POST",
        body: fd,
      });
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: "vision" | "client_ocr";
        parsed?: ParsedRussianPassport | null;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setStatus({ kind: "err", text: data.error ?? "Не удалось обработать фото паспорта." });
        return;
      }

      let parsed: ParsedRussianPassport | null = data.parsed ?? null;
      if (data.mode === "client_ocr" || !parsed) {
        setStatus({ kind: "info", text: "Распознаём текст на устройстве…" });
        const tess = await loadTesseractInBrowser();
        const ocrRes = await tess.recognize(file, "rus");
        parsed = parseRussianPassportText(ocrRes?.data?.text ?? "");
      }

      let filled = 0;
      if (onParsed && parsed) {
        const resCount = onParsed(parsed);
        filled = typeof resCount === "number" ? resCount : [parsed.fullName, parsed.passport, parsed.birthDate, parsed.address].filter(Boolean).length;
      } else {
        filled = applyParsedToForm(rootRef.current, parsed);
      }

      if (filled > 0) {
        setStatus({
          kind: "ok",
          text: `Заполнено полей: ${filled}. Проверьте распознанные данные перед сохранением.`,
        });
      } else {
        setStatus({
          kind: "err",
          text: "Не удалось уверенно распознать поля. Сделайте более чёткое фото при хорошем освещении или заполните вручную.",
        });
      }
    } catch {
      setStatus({
        kind: "err",
        text: "Ошибка распознавания паспорта. Попробуйте другое фото или введите данные вручную.",
      });
    } finally {
      setBusy(false);
    }
  }

  function triggerScan() {
    if (offline) {
      setStatus({ kind: "info", text: OFFLINE_HINT });
      return;
    }
    inputRef.current?.click();
  }

  const statusBox = status ? (
    <div
      role="status"
      className={
        "mt-2 rounded-xl px-3 py-2 text-xs " +
        (status.kind === "ok"
          ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
          : status.kind === "err"
            ? "bg-rose-50 text-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
            : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200")
      }
    >
      {status.text}
    </div>
  ) : null;

  if (compact) {
    return (
      <div ref={rootRef} className="flex flex-col items-end">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={triggerScan}
            title="Сфотографировать паспорт"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-emerald-200/80 bg-[#edf7f1] text-[#148f47] transition hover:bg-[#e0f2e7] active:scale-95 dark:border-emerald-800/70 dark:bg-emerald-950/60 dark:text-emerald-300"
          >
            <svg viewBox="0 0 24 24" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
              <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
              <circle cx="12" cy="13" r="4" />
            </svg>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={triggerScan}
            className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-[#0f2d1e]/[0.12] bg-white px-2.5 text-xs font-medium text-[#0d2118] transition hover:bg-[#f3f7f4] active:scale-95 dark:border-emerald-400/20 dark:bg-[#142c21] dark:text-emerald-100"
          >
            <svg viewBox="0 0 24 24" className="size-3.5 text-[#148f47] dark:text-emerald-300" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 7V5a2 2 0 0 1 2-2h2M17 3h2a2 2 0 0 1 2 2v2M21 17v2a2 2 0 0 1-2 2h-2M7 21H5a2 2 0 0 1-2-2v-2" />
              <path d="M7 12h10" />
            </svg>
            {busy ? "Распознаём…" : "Сканировать"}
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
        {statusBox}
      </div>
    );
  }

  return (
    <div ref={rootRef} className="sm:col-span-2">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-emerald-200/80 bg-[#f1f7f4] px-3.5 py-2.5 dark:border-emerald-900/60 dark:bg-emerald-950/30">
        <div className="min-w-0">
          <div className="text-sm font-medium text-slate-800 dark:text-emerald-100">
            Быстрое заполнение по фото паспорта
          </div>
          <p className="muted text-xs">
            Подставит ФИО, серию/номер, дату рождения и адрес — проверьте перед сохранением.
          </p>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={triggerScan}
          className="btn-sec btn-sm inline-flex shrink-0 items-center gap-1.5"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
            <circle cx="12" cy="13" r="4" />
          </svg>
          {busy ? "Распознаём…" : "Сканировать паспорт"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handleFileChange}
          className="hidden"
        />
      </div>
      {statusBox}
    </div>
  );
}
