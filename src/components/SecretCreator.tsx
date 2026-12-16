"use client";
import { useActionState, type ReactNode } from "react";
import type { KeyState } from "@/app/(app)/settings/actions";
import { CopyButton } from "./CopyButton";
import { SubmitButton } from "./SubmitButton";

export function SecretCreator({ action, children, submit, hint }: { action: (s: KeyState, fd: FormData) => Promise<KeyState>; children: ReactNode; submit: string; hint: string }) {
  const [state, formAction] = useActionState(action, null);
  return (
    <form action={formAction} className="space-y-3">
      {children}
      <SubmitButton>{submit}</SubmitButton>
      {state?.error && <p className="text-sm text-rose-600">{state.error}</p>}
      {state?.key && (
        <div className="page-enter rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/40">
          <p className="mb-2 font-medium">{hint}</p>
          <div className="flex items-center gap-2"><code className="break-all rounded bg-white px-2 py-1 text-xs dark:bg-slate-900">{state.key}</code><CopyButton text={state.key} /></div>
          <p className="muted mt-2 text-xs">Обновите страницу, чтобы увидеть его в списке.</p>
        </div>
      )}
    </form>
  );
}
