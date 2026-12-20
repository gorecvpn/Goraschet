import type { Client, User } from "@prisma/client";
import { Field } from "./ui";
import { SubmitButton } from "./SubmitButton";
import { PassportScanButton } from "./PassportScanButton";
import { formatPhone } from "@/lib/normalize";

export function ClientForm({ action, client, managers, next, submit = "Сохранить" }: { action: (fd: FormData) => Promise<void>; client?: Client | null; managers?: Pick<User, "id" | "name">[]; next?: string; submit?: string }) {
  const c = client;
  return (
    <form action={action} className="grid gap-3 sm:grid-cols-2">
      {next && <input type="hidden" name="next" value={next} />}
      <PassportScanButton />
      <Field label="ФИО *" className="sm:col-span-2"><input name="fullName" required defaultValue={c?.fullName} className="input" /></Field>
      <Field label="Телефон *"><input name="phone" type="tel" required defaultValue={c ? formatPhone(c.phone) : ""} placeholder="+7 900 000-00-00" className="input" /></Field>
      <Field label="Доп. телефон"><input name="phone2" type="tel" defaultValue={c?.phone2 ? formatPhone(c.phone2) : ""} className="input" /></Field>
      <Field label="Telegram Chat ID (для автонапоминаний)"><input name="telegramChatId" defaultValue={c?.telegramChatId ?? ""} placeholder="Например, 123456789" className="input" /></Field>
      <Field label="Паспорт (серия и номер)"><input name="passport" defaultValue={c?.passport ?? ""} placeholder="0000 000000" className="input" /></Field>
      <Field label="Кем и когда выдан"><input name="passportIssued" defaultValue={c?.passportIssued ?? ""} className="input" /></Field>
      <Field label="Дата рождения"><input name="birthDate" type="date" defaultValue={c?.birthDate?.toISOString().slice(0, 10) ?? ""} className="input" /></Field>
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
      <div className="sm:col-span-2"><SubmitButton>{submit}</SubmitButton></div>
    </form>
  );
}
