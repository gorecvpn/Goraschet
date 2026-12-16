import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { Calculator } from "@/components/Calculator";

export const metadata = { title: "Калькулятор рассрочки с наценкой", description: "Бесплатный калькулятор рассрочки: наценка в месяц или за срок, первый взнос, округление и график платежей." };

export default function PublicCalculator() {
  return (
    <div className="min-h-screen">
      <PublicHeader />
      <main className="page-enter mx-auto max-w-6xl px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight">Калькулятор рассрочки с наценкой</h1>
        <p className="muted mb-6 mt-2 max-w-2xl">Посчитайте наценку, сумму договора и ежемесячный платёж. Расчёт тот же, что и при оформлении договора в Горасчёте.</p>
        <Calculator />
        <section className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="card"><h2 className="font-semibold">Как считается</h2><ol className="muted mt-2 list-inside list-decimal space-y-1 text-sm"><li>База наценки = остаток после взноса (или цена товара).</li><li>Наценка = база × ставка (× срок, если ставка помесячная).</li><li>Сумма договора = цена + наценка.</li><li>Платёж = (сумма договора − взнос) ÷ срок; разница от округления — в последний платёж.</li></ol></div>
          <div className="card"><h2 className="font-semibold">Чем отличается от кредита</h2><p className="muted mt-2 text-sm">Наценка известна в день сделки и больше не меняется: нет процентов на остаток и нет штрафов за просрочку. Продавец продаёт свой товар дороже, покупатель платит частями.</p><Link href="/register" className="btn mt-4">Вести договоры в Горасчёте</Link></div>
        </section>
      </main>
    </div>
  );
}
