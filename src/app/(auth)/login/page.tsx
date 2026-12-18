import Link from "next/link";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { loginAction } from "../actions";

export const metadata = { title: "Вход" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="card rounded-[28px] p-6 sm:p-8">
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">С возвращением</h1>
      <p className="muted mb-6 text-sm">Войдите, чтобы продолжить работу с договорами.</p>
      <Flash err={sp.err} ok={sp.ok} />
      <form action={loginAction} className="space-y-4">
        <label className="block"><span className="label">E-mail</span><input name="email" type="email" required autoComplete="username" className="input" /></label>
        <label className="block"><span className="label">Пароль</span><input name="password" type="password" required autoComplete="current-password" className="input" /></label>
        <SubmitButton className="btn w-full py-3 text-sm">Войти в кабинет</SubmitButton>
      </form>
      <div className="mt-6 rounded-2xl border border-emerald-200/80 bg-[#f3f9f5] p-3.5 text-center dark:border-emerald-800/40 dark:bg-emerald-950/40">
        <div className="text-xs font-semibold text-[#0d2118] dark:text-white">Хотите купить или продать в рассрочку?</div>
        <Link href="/me/login" className="link mt-1 inline-block text-sm font-bold">
          Вход для покупателей и продавцов (телефон + PIN) →
        </Link>
      </div>
      <p className="muted mt-5 text-center text-sm">Нет аккаунта компании? <Link href="/register" className="link">Создать компанию</Link></p>
      <p className="mt-2 text-center text-xs text-[#6b8577] dark:text-emerald-200/45">Забыли пароль — владелец компании задаст новый в разделе «Сотрудники».</p>
    </div>
  );
}
