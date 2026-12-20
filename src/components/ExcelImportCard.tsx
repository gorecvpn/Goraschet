"use client";

import { useState } from "react";
import { Card } from "./ui";
import { formatRub } from "@/lib/money";

interface PreviewRow {
  rowNumber: number;
  fullName: string;
  phone: string;
  productName: string;
  price: number;
  markup: number;
  downPayment: number;
  termMonths: number;
  startDate: string;
  alreadyPaid: number;
}

interface PreviewError {
  rowNumber: number;
  message: string;
}

export function ExcelImportCard() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{
    validCount: number;
    errorCount: number;
    rows: PreviewRow[];
    errors: PreviewError[];
  } | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function handlePreview() {
    if (!file) return;
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/import/preview", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErr(data.error ?? "Не удалось проверить файл");
        setPreview(null);
      } else {
        setPreview({
          validCount: data.validCount,
          errorCount: data.errorCount,
          rows: data.rows ?? [],
          errors: data.errors ?? [],
        });
      }
    } catch {
      setErr("Ошибка при проверке файла");
    } finally {
      setBusy(false);
    }
  }

  async function handleCommit() {
    if (!file) return;
    setBusy(true);
    setErr(null);
    setResult(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/import/commit", { method: "POST", body: fd });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setErr(data.error ?? "Ошибка импорта");
      } else {
        setResult(
          `Готово! Создано клиентов: ${data.clientsCreated} (найдено существующих: ${data.clientsReused}), договоров: ${data.contractsCreated}, перенесено оплат: ${data.paymentsCreated}.`
        );
        setPreview(null);
        setFile(null);
      }
    } catch {
      setErr("Ошибка сети при импорте");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Импорт из Excel / CSV">
      <p className="muted mb-3 text-sm">
        Перенесите действующих клиентов, договоры и уже внесённые оплаты за пару минут. Поле «Уже оплачено» автоматически зачтёт первый взнос и погасит график, чтобы остаток долга совпал с тетрадью 1-в-1.
      </p>

      <div className="flex flex-wrap items-center gap-2">
        <a href="/api/import/template" className="btn-sec btn-sm">
          Скачать шаблон (.xlsx)
        </a>
        <label className="btn-sec btn-sm cursor-pointer">
          {file ? file.name : "Выбрать файл (.xlsx / .csv)"}
          <input
            type="file"
            accept=".xlsx,.csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0] ?? null;
              setFile(f);
              setPreview(null);
              setResult(null);
              setErr(null);
            }}
          />
        </label>
        {file && (
          <button type="button" disabled={busy} onClick={handlePreview} className="btn btn-sm">
            {busy ? "Проверяем…" : "Проверить файл"}
          </button>
        )}
      </div>

      {err && <p className="mt-3 text-sm text-rose-600 dark:text-rose-400">{err}</p>}
      {result && <p className="mt-3 text-sm font-medium text-emerald-700 dark:text-emerald-300">{result}</p>}

      {preview && (
        <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#f1f7f4] px-3 py-2 text-sm dark:bg-emerald-950/40">
            <span>
              Готово к импорту: <b>{preview.validCount}</b> · ошибок: <b>{preview.errorCount}</b>
            </span>
            {preview.validCount > 0 && (
              <button type="button" disabled={busy} onClick={handleCommit} className="btn btn-sm">
                {busy ? "Импортируем…" : `Импортировать (${preview.validCount})`}
              </button>
            )}
          </div>

          {preview.errors.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">
              <div className="mb-1 font-semibold">Ошибки в файле (эти строки будут пропущены):</div>
              <ul className="list-disc space-y-0.5 pl-4">
                {preview.errors.slice(0, 10).map((e, i) => (
                  <li key={i}>
                    Строка {e.rowNumber}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {preview.rows.length > 0 && (
            <div className="overflow-x-auto rounded-xl border border-slate-100 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-600 dark:bg-slate-900/60 dark:text-slate-300">
                  <tr>
                    <th className="px-2.5 py-2">Клиент</th>
                    <th className="px-2.5 py-2">Товар</th>
                    <th className="px-2.5 py-2">Итого</th>
                    <th className="px-2.5 py-2">Оплачено</th>
                    <th className="px-2.5 py-2">Остаток</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {preview.rows.slice(0, 10).map((r) => {
                    const total = r.price + r.markup;
                    const rem = Math.max(0, total - r.alreadyPaid);
                    return (
                      <tr key={r.rowNumber}>
                        <td className="px-2.5 py-1.5 font-medium">{r.fullName}</td>
                        <td className="px-2.5 py-1.5">{r.productName}</td>
                        <td className="px-2.5 py-1.5">{formatRub(total)}</td>
                        <td className="px-2.5 py-1.5">{formatRub(r.alreadyPaid)}</td>
                        <td className="px-2.5 py-1.5 font-semibold">{formatRub(rem)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
