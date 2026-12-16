import Link from "next/link";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { registerAction } from "../actions";

export const metadata = { title: "Регистрация" };

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const closed = process.env.REGISTRATION_OPEN === "false";
  return (
    <div className="card p-6 sm:p-8">
      <h1 className="text-2xl font-semibold tracking-tight">Новая компания</h1>
      <p className="muted mb-5 text-sm">Пробный период — {process.env.TRIAL_DAYS ?? 7} дней, без оплаты и карты.</p>
      <Flash err={sp.err} />
      {closed ? (
        <p className="text-sm">Самостоятельная регистрация отключена администратором.</p>
      ) : (
        <form action={registerAction} className="space-y-3">
          <label className="block"><span className="label">Название компании — так она будет называться в договорах и квитанциях</span><input name="company" required className="input" /></label>
          <label className="block"><span className="label">Ваше имя</span><input name="name" required className="input" /></label>
          <label className="block"><span className="label">Телефон</span><input name="phone" type="tel" required placeholder="+7 900 000-00-00" className="input" /></label>
          <label className="block"><span className="label">E-mail (логин)</span><input name="email" type="email" required className="input" /></label>
          <label className="block"><span className="label">Пароль (от 8 символов)</span><input name="password" type="password" minLength={8} required className="input" autoComplete="new-password" /></label>
          <label className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
            <input type="checkbox" name="blacklist" className="mt-1 accent-brand-600" />
            <span>Подключить общий чёрный список: видеть, если клиент не платил в другой компании, и отмечать своих неплательщиков. Обязуюсь получать согласие клиентов на передачу их данных.</span>
          </label>
          <SubmitButton className="btn w-full py-2.5">Создать компанию</SubmitButton>
        </form>
      )}
      <p className="muted mt-5 text-center text-sm">Уже есть аккаунт? <Link href="/login" className="link">Войти</Link></p>
    </div>
  );
}
