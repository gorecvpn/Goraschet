"use client";

import { useRef, useState } from "react";
import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";

export function AboutRatingModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const open = () => {
    setDone(false);
    setError(null);
    dialogRef.current?.showModal();
  };

  const close = () => {
    dialogRef.current?.close();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ rating, comment }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Не удалось отправить оценку");
        return;
      }
      playSuccessSound();
      triggerHaptic(15, true);
      setDone(true);
      setComment("");
    } catch {
      setError("Нет связи с сервером. Попробуйте позже.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" onClick={open} className="btn btn-sm">
        Оценить приложение
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#0d2118] dark:text-white">Оценить ГораСчёт</h2>
              <p className="muted mt-0.5 text-xs">Ваш отзыв поможет сделать приложение ещё удобнее</p>
            </div>
            <button
              type="button"
              onClick={close}
              className="rounded-full px-2.5 py-1 text-sm text-slate-500 hover:bg-slate-100 dark:hover:bg-emerald-950/60"
              aria-label="Закрыть"
            >
              ✕
            </button>
          </div>

          {done ? (
            <div className="mt-5 rounded-2xl border border-emerald-200/80 bg-[#e9fbf1] p-4 text-center dark:border-emerald-800/80 dark:bg-emerald-950/50">
              <div className="text-2xl">✓</div>
              <div className="mt-1 font-semibold text-[#0f6d34] dark:text-emerald-200">
                Спасибо за оценку ({rating} из 5)!
              </div>
              <p className="muted mt-1 text-xs">Отзыв сохранён и передан команде ГораСчёта.</p>
              <button type="button" onClick={close} className="btn btn-sm mt-4">
                Готово
              </button>
            </div>
          ) : (
            <form onSubmit={(e) => void submit(e)} className="mt-4 space-y-4">
              <div className="flex items-center justify-center gap-2 py-2" role="radiogroup" aria-label="Оценка от 1 до 5">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => {
                      setRating(star);
                      triggerHaptic(8, true);
                    }}
                    aria-label={`Оценка ${star}`}
                    aria-pressed={rating === star}
                    className={
                      "flex h-11 w-11 items-center justify-center rounded-2xl text-2xl transition active:scale-95 " +
                      (star <= rating
                        ? "bg-[#e6f7ee] text-[#16A34A] dark:bg-emerald-900/60 dark:text-emerald-300"
                        : "bg-slate-100 text-slate-300 dark:bg-slate-800 dark:text-slate-600")
                    }
                  >
                    ★
                  </button>
                ))}
              </div>

              <label className="block">
                <span className="label">Комментарий (необязательно)</span>
                <textarea
                  rows={3}
                  maxLength={1000}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="Что нравится или что стоит улучшить?"
                  className="input resize-none"
                />
              </label>

              {error && <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{error}</p>}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="btn-sec btn-sm">
                  Отмена
                </button>
                <button type="submit" disabled={busy} className="btn btn-sm">
                  {busy ? "Отправка…" : "Отправить оценку"}
                </button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
