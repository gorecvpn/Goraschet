import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentPerson } from "@/lib/personAuth";
import { Flash } from "@/components/Flash";
import { PhoneVerifyFlow } from "@/components/PhoneVerifyFlow";
import { personRegisterAction } from "../actions";

export const metadata = { title: "Регистрация по телефону" };

export default async function MeRegisterPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const person = await getCurrentPerson();
  if (person) redirect("/me");
  const sp = await searchParams;

  return (
    <div className="mx-auto max-w-md">
      <div className="card rounded-[28px] p-6 sm:p-8">
        <span className="inline-flex items-center rounded-full bg-emerald-500/10 px-3 py-1 text-xs font-bold text-[#138a40] dark:bg-emerald-400/15 dark:text-emerald-300">
          Бесплатный звонок 8-800 · 7-значный ID
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
          Регистрация в кабинете «Сделка Мурабаха»
        </h1>
        <p className="muted mt-1 mb-6 text-sm">
          Подтвердите номер бесплатным звонком и придумайте 6-значный PIN — вы сразу получите свой 7-значный ID и QR-код.
        </p>

        <Flash err={sp.err} ok={sp.ok} />
        <PhoneVerifyFlow purpose="REGISTER" action={personRegisterAction} />

        <p className="muted mt-6 text-center text-sm">
          Уже есть аккаунт?{" "}
          <Link href="/me/login" className="link font-semibold">
            Войти по PIN
          </Link>
        </p>
      </div>
    </div>
  );
}
