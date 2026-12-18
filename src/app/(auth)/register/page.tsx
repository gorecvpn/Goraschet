import Link from "next/link";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { registerAction } from "../actions";

export const metadata = { title: "Регистрация" };
export const dynamic = "force-dynamic";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ err?: string }> }) {
  const sp = await searchParams;
  const closed = process.env.REGISTRATION_OPEN === "false";
  return (
    <div className="card rounded-[28px] p-6 sm:p-8">
      <h1 className="text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">Новая компания</h1>
      <p className="muted mb-6 text-sm">Учёт рассрочки, графиков платежей, касс и прибыли.</p>
      <Flash err={sp.err} />
      {closed ? (
        <div className="rounded-2xl border border-amber-300/70 bg-amber-50/80 p-4 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-950/30 dark:text-amber-200">
          Регистрация новых компаний временно приостановлена.
        </div>
      ) : (
        <form action={registerAction} className="space-y-3.5">
          <label className="block"><span className="label">Название компании — так она будет называться в договорах и квитанциях</span><input name="company" required className="input" /></label>
          <label className="block"><span className="label">Ваше имя</span><input name="name" required className="input" /></label>
          <label className="block"><span className="label">Телефон</span><input name="phone" type="tel" required placeholder="+7 900 000-00-00" className="input" /></label>
          <label className="block"><span className="label">E-mail (логин)</span><input name="email" type="email" required className="input" /></label>
          <label className="block"><span className="label">Пароль (от 8 символов)</span><input name="password" type="password" minLength={8} required className="input" autoComplete="new-password" /></label>
          <label className="flex items-start gap-2.5 rounded-2xl border border-[#0f2d1e]/[0.06] bg-[#f1fcf5] p-3.5 text-xs leading-relaxed dark:border-emerald-400/12 dark:bg-emerald-950/35">
            <input type="checkbox" name="blacklist" className="mt-0.5 accent-[#19b965]" />
            <span>Подключить общий чёрный список: видеть, если клиент не платил в другой компании, и отмечать своих неплательщиков. Обязуюсь получать согласие клиентов на передачу их данных.</span>
          </label>
          <SubmitButton className="btn w-full py-3 text-sm">Создать компанию</SubmitButton>
        </form>
      )}
      <p className="muted mt-6 text-center text-sm">Уже есть аккаунт? <Link href="/login" className="link">Войти</Link></p>
    </div>
  );
}
