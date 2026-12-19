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
      <p className="muted mb-6 text-sm">Войдите, чтобы продолжить работу с договорами и финансами.</p>
      <Flash err={sp.err} ok={sp.ok} />
      <form action={loginAction} className="space-y-4">
        <label className="block"><span className="label">E-mail</span><input name="email" type="email" required autoComplete="username" className="input" /></label>
        <label className="block">
          <span className="mb-1 flex items-center justify-between gap-2">
            <span className="label mb-0">Пароль</span>
            <Link href="/forgot-password" className="text-xs font-medium text-[#148f47] hover:underline dark:text-emerald-300">
              Забыли пароль?
            </Link>
          </span>
          <input name="password" type="password" required autoComplete="current-password" className="input" />
        </label>
        <SubmitButton className="btn w-full py-3 text-sm">Войти в кабинет</SubmitButton>
      </form>
      <p className="muted mt-5 text-center text-sm">Нет аккаунта компании? <Link href="/register" className="link">Создать компанию</Link></p>
      <p className="mt-2 text-center text-xs text-[#6b8577] dark:text-emerald-200/45">
        Сотрудникам также может сбросить пароль владелец компании в разделе «Сотрудники».
      </p>
    </div>
  );
}
