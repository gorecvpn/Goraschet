import Link from "next/link";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { loginAction } from "../actions";

export const metadata = { title: "Вход" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="card p-6 sm:p-8">
      <h1 className="mb-1 text-2xl font-semibold tracking-tight">С возвращением</h1>
      <p className="muted mb-5 text-sm">Войдите, чтобы продолжить работу с договорами.</p>
      <Flash err={sp.err} ok={sp.ok} />
      <form action={loginAction} className="space-y-3">
        <label className="block"><span className="label">E-mail</span><input name="email" type="email" required autoComplete="username" className="input" /></label>
        <label className="block"><span className="label">Пароль</span><input name="password" type="password" required autoComplete="current-password" className="input" /></label>
        <SubmitButton className="btn w-full py-2.5">Войти</SubmitButton>
      </form>
      <p className="muted mt-5 text-center text-sm">Нет аккаунта? <Link href="/register" className="link">Создать компанию</Link></p>
      <p className="mt-2 text-center text-xs text-slate-400">Забыли пароль — владелец компании задаст новый в разделе «Сотрудники».</p>
    </div>
  );
}
