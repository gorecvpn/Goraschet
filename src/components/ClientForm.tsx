"use client";

import { useState, type FormEvent } from "react";
import type { Client, User } from "@prisma/client";
import { Field } from "./ui";
import { SubmitButton } from "./SubmitButton";
import { PassportScanButton } from "./PassportScanButton";
import { formatPhone } from "@/lib/normalize";

/**
 * Единая форма «Новый клиент» / редактирование клиента для онлайна и офлайна.
 * Онлайн: action — серверное действие (как раньше).
 * Офлайн: offlineMode + onOfflineSubmit — родитель ставит операцию client_create
 * в офлайн-очередь и обновляет локальный снимок.
 */
export function ClientForm({ action, client, managers, next, submit = "Сохранить", offlineMode = false, onOfflineSubmit, onCancel }: {
  action?: (fd: FormData) => Promise<void>;
  client?: Client | null;
  managers?: Pick<User, "id" | "name">[];
  next?: string;
  submit?: string;
  offlineMode?: boolean;
  onOfflineSubmit?: (fd: FormData) => Promise<boolean | void> | boolean | void;
  onCancel?: () => void;
}) {
  const c = client;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const offline = offlineMode && !!onOfflineSubmit;
  async function handleOfflineSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!offline || pending) return;
    setError(null);
    const fd = new FormData(e.currentTarget);
    setPending(true);
    try {
      await onOfflineSubmit!(fd);
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "Не удалось сохранить клиента");
    } finally {
      setPending(false);
    }
  }
  const bd = c?.birthDate as Date | string | null | undefined;
  const birthDefault = bd ? (typeof bd === "string" ? bd.slice(0, 10) : bd.toISOString().slice(0, 10)) : "";
  return (
    <form {...(offline ? { onSubmit: handleOfflineSubmit } : { action })} className="grid gap-3 sm:grid-cols-2">
      {next && <input type="hidden" name="next" value={next} />}
      <PassportScanButton offline={offline} />
      <Field label="ФИО *" className="sm:col-span-2"><input name="fullName" required defaultValue={c?.fullName} className="input" /></Field>
      <Field label="Телефон *"><input name="phone" type="tel" required defaultValue={c ? formatPhone(c.phone) : ""} placeholder="+7 900 000-00-00" className="input" /></Field>
      <Field label="Доп. телефон"><input name="phone2" type="tel" defaultValue={c?.phone2 ? formatPhone(c.phone2) : ""} className="input" /></Field>
      <Field label="Telegram Chat ID (для автонапоминаний)"><input name="telegramChatId" defaultValue={c?.telegramChatId ?? ""} placeholder="Например, 123456789" className="input" /></Field>
      <Field label="Паспорт (серия и номер)"><input name="passport" defaultValue={c?.passport ?? ""} placeholder="0000 000000" className="input" /></Field>
      <Field label="Кем и когда выдан"><input name="passportIssued" defaultValue={c?.passportIssued ?? ""} className="input" /></Field>
      <Field label="Дата рождения"><input name="birthDate" type="date" defaultValue={birthDefault} className="input" /></Field>
      <Field label="Место работы"><input name="workplace" defaultValue={c?.workplace ?? ""} className="input" /></Field>
      <Field label="Адрес" className="sm:col-span-2"><input name="address" defaultValue={c?.address ?? ""} className="input" /></Field>
      <Field label="Контакт родственника / поручителя" className="sm:col-span-2"><input name="guarantor" defaultValue={c?.guarantor ?? ""} className="input" /></Field>
      <Field label="Заметки" className="sm:col-span-2"><textarea name="notes" rows={3} defaultValue={c?.notes ?? ""} className="input" /></Field>
      {managers && managers.length > 0 && (
        <Field label="Ответственный менеджер">
          <select name="managerId" defaultValue={c?.managerId ?? ""} className="input">
            <option value="">— не назначен —</option>
            {managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </Field>
      )}
      {error && (
        <div role="alert" className="sm:col-span-2 rounded-2xl border border-rose-200/80 bg-rose-50/95 px-3.5 py-2.5 text-sm font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-200">{error}</div>
      )}
      {offline ? (
        <div className="flex flex-wrap gap-2 sm:col-span-2">
          <button type="submit" disabled={pending} className="btn">{pending ? "…" : submit}</button>
          {onCancel && <button type="button" onClick={onCancel} className="btn-sec">Отмена</button>}
        </div>
      ) : (
        <div className="sm:col-span-2"><SubmitButton>{submit}</SubmitButton></div>
      )}
    </form>
  );
}
