"use client";

export function UnsavedChangesModal({
  open,
  onCloseConfirm,
  onStay,
}: {
  open: boolean;
  onCloseConfirm: () => void;
  onStay: () => void;
}) {
  if (!open) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="unsaved-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={onStay}
    >
      <div
        className="w-full max-w-sm rounded-3xl border border-[#0f2d1e]/[0.08] bg-white p-6 text-center shadow-[0_24px_60px_rgba(13,33,24,0.22)] dark:border-emerald-400/15 dark:bg-[#10241b]"
        onClick={(e) => e.stopPropagation()}
      >
        <h3
          id="unsaved-modal-title"
          className="text-lg font-semibold tracking-tight text-[#0d2118] dark:text-white"
        >
          Закрыть без сохранения?
        </h3>
        <p className="mt-1.5 text-sm text-[#567164] dark:text-emerald-100/70">
          Введённые данные будут потеряны.
        </p>
        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={onCloseConfirm}
            className="w-full rounded-2xl bg-rose-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-rose-700 active:scale-[0.98]"
          >
            Закрыть
          </button>
          <button
            type="button"
            onClick={onStay}
            className="w-full rounded-2xl border border-[#0f2d1e]/[0.12] bg-white px-4 py-3 text-sm font-semibold text-[#0d2118] transition hover:bg-[#f4f8f5] active:scale-[0.98] dark:border-emerald-400/20 dark:bg-[#152e23] dark:text-white dark:hover:bg-[#1b3a2c]"
          >
            Остаться
          </button>
        </div>
      </div>
    </div>
  );
}
