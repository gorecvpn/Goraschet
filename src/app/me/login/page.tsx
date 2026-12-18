import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentPerson } from "@/lib/personAuth";
import { Flash } from "@/components/Flash";
import { RuPhoneInput } from "@/components/RuPhoneInput";
import { SubmitButton } from "@/components/SubmitButton";
import { personLoginAction } from "../actions";

export const metadata = { title: "Вход для покупателей и продавцов" };

export default async function MeLoginPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const person = await getCurrentPerson();
  if (person) redirect("/me");
  const sp = await searchParams;

  return (
    <div className="mx-auto max-w-md">
      <div className="card rounded-[28px] p-6 sm:p-8">
        <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-[#138a40] dark:bg-emerald-400/15 dark:text-emerald-300">
          Единый кабинет · Купить / Продать
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
          Вход по телефону и PIN
        </h1>
        <p className="muted mt-1 mb-6 text-sm">
          Быстрый ежедневный вход без звонка — по номеру телефона и 6-значному PIN-коду.
        </p>

        <Flash err={sp.err} ok={sp.ok} />

        <form action={personLoginAction} className="space-y-4">
          <label className="block">
            <span className="label">Номер телефона</span>
            <RuPhoneInput name="phone" autoFocus />
          </label>
          <label className="block">
            <span className="label">6-значный PIN</span>
            <input
              name="pin"
              type="password"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              autoComplete="current-password"
              placeholder="••••••"
              className="input text-center text-lg tracking-[0.4em] tabular-nums"
            />
          </label>
          <SubmitButton className="btn w-full py-3 text-sm">Войти в кабинет</SubmitButton>
        </form>

        <div className="mt-6 space-y-2.5 border-t border-[#0f2d1e]/[0.07] pt-5 text-center text-sm dark:border-emerald-400/10">
          <p className="muted">
            Впервые здесь?{" "}
            <Link href="/me/register" className="link font-semibold">
              Регистрация по звонку 8-800
            </Link>
          </p>
          <p className="muted text-xs">
            Забыли PIN?{" "}
            <Link href="/me/reset-pin" className="link">
              Сбросить PIN по звонку SMS.RU
            </Link>
          </p>
          <p className="pt-2 text-xs text-[#6b8577] dark:text-emerald-200/50">
            Вы компания рассрочки?{" "}
            <Link href="/login" className="link">
              Войти в CRM компании
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
