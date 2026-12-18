import Link from "next/link";
import { Flash } from "@/components/Flash";
import { PhoneVerifyFlow } from "@/components/PhoneVerifyFlow";
import { personResetPinAction } from "../actions";

export const metadata = { title: "Сброс PIN-кода" };

export default async function MeResetPinPage({ searchParams }: { searchParams: Promise<{ err?: string; ok?: string }> }) {
  const sp = await searchParams;

  return (
    <div className="mx-auto max-w-md">
      <div className="card rounded-[28px] p-6 sm:p-8">
        <span className="inline-flex items-center rounded-full bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
          Восстановление доступа
        </span>
        <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
          Сброс 6-значного PIN
        </h1>
        <p className="muted mt-1 mb-6 text-sm">
          Подтвердите номер телефона бесплатным звонком через SMS.RU и задайте новый PIN-код.
        </p>

        <Flash err={sp.err} ok={sp.ok} />
        <PhoneVerifyFlow purpose="RESET_PIN" action={personResetPinAction} />

        <p className="muted mt-6 text-center text-sm">
          Вспомнили PIN?{" "}
          <Link href="/me/login" className="link font-semibold">
            Вернуться ко входу
          </Link>
        </p>
      </div>
    </div>
  );
}
