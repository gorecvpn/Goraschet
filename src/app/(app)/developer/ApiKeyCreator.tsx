"use client";
import { useState, useTransition } from "react";
import { CopyButton } from "@/components/CopyButton";
import { createApiKeyAction } from "./actions";

export function ApiKeyCreator() {
  const [name, setName] = useState("");
  const [token, setToken] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setErr(null);
    startTransition(async () => {
      const res = await createApiKeyAction(name);
      if (res.error) setErr(res.error);
      else if (res.token) {
        setToken(res.token);
        setName("");
      }
    });
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="flex flex-col gap-2 sm:flex-row">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
          placeholder="Название ключа (например, Сайт или CRM)"
          className="input flex-1"
        />
        <button type="submit" disabled={pending} className="btn shrink-0">
          {pending ? "Создаём…" : "Создать ключ"}
        </button>
      </form>
      {err && <p className="text-sm text-rose-600 dark:text-rose-400">{err}</p>}
      {token && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/70 p-3 text-sm dark:bg-emerald-950/30">
          <div className="font-semibold">Ключ создан — сохраните его сейчас, повторно он не показывается:</div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <code className="break-all rounded-lg bg-white/80 px-2.5 py-1 text-xs dark:bg-black/30">{token}</code>
            <CopyButton text={token} label="Скопировать" />
          </div>
        </div>
      )}
    </div>
  );
}
