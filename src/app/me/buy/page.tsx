import Link from "next/link";
import { requirePerson } from "@/lib/personAuth";
import { Flash } from "@/components/Flash";
import { P2pBuyForm } from "@/components/P2pBuyForm";
import { createP2pDealAction } from "../actions";
import { getFeatureFlags } from "@/lib/featureFlags";
import { FeatureDisabledNotice } from "@/components/MaintenanceScreen";

export const metadata = { title: "Покупаю в рассрочку · Сделка Мурабаха" };

export default async function MeBuyPage({
  searchParams,
}: {
  searchParams: Promise<{ seller?: string; err?: string; ok?: string }>;
}) {
  const [person, flags] = await Promise.all([requirePerson(), getFeatureFlags()]);
  if (!flags.exchangeEnabled) {
    return (
      <FeatureDisabledNotice
        title="Биржа Мурабаха временно отключена администратором"
        message="Оформление новых сделок Мурабаха временно приостановлено. Пожалуйста, попробуйте позже."
        backHref="/me"
        backLabel="← В кабинет"
      />
    );
  }
  const sp = await searchParams;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
            Новая покупка в рассрочку
          </h1>
          <p className="muted mt-1 text-sm">
            Укажите 7-значный ID продавца и товар. После подтверждения продавцом заявку увидят компании рассрочки.
          </p>
        </div>
        <Link href="/me" className="btn-sec btn-sm shrink-0">← В кабинет</Link>
      </div>

      <Flash err={sp.err} ok={sp.ok} />

      <P2pBuyForm
        action={createP2pDealAction}
        initialSellerId={sp.seller ?? ""}
        defaults={{
          fullName: person.fullName ?? "",
          city: person.city ?? "",
          passport: person.passport ?? "",
          address: person.address ?? "",
          workplace: person.workplace ?? "",
          monthlyIncomeRub: person.monthlyIncome ? String(person.monthlyIncome / 100) : "",
        }}
      />
    </div>
  );
}
