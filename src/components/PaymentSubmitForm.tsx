"use client";

import { useState, useTransition, type FormEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { addPaymentResultAction } from "@/app/(app)/contracts/actions";
import { playSuccessSound, triggerHaptic } from "@/lib/pwaFeedback";

/**
 * Форма приёма оплаты с клиентской навигацией после ответа сервера.
 * Избегает redirect() внутри Server Action (в Next.js 15 + React 19
 * RedirectErrorBoundary временно/намертво рендерит null внутри <main> при
 * редиректе на тот же маршрут с query-параметрами).
 */
export function PaymentSubmitForm({
  children,
  submitLabel,
  footer,
  className = "space-y-3",
}: {
  children: ReactNode;
  submitLabel: string;
  footer?: ReactNode;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    setError(null);
    const fd = new FormData(e.currentTarget);
    startTransition(async () => {
      try {
        const res = await addPaymentResultAction(fd);
        if (!res.ok) {
          setError(res.error);
          return;
        }
        playSuccessSound();
        triggerHaptic(15);
        router.replace(res.redirect, { scroll: true });
        router.refresh();
        if (typeof window !== "undefined") {
          window.scrollTo({ top: 0, behavior: "instant" });
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Не удалось провести оплату. Попробуйте ещё раз.");
      }
    });
  }

  return (
    <form onSubmit={handleSubmit} className={className}>
      {error && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200"
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-rose-600 text-xs text-white">!</span>
          <span>{error}</span>
        </div>
      )}
      {children}
      <button type="submit" disabled={pending} className="btn w-full py-2.5">
        {pending ? "Принимаем…" : submitLabel}
      </button>
      {footer}
    </form>
  );
}
