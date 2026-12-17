import Link from "next/link";
import { PublicHeader } from "@/components/PublicHeader";
import { Calculator } from "@/components/Calculator";

export const metadata = { title: "Калькулятор рассрочки с наценкой", description: "Бесплатный калькулятор рассрочки: наценка в месяц или за срок, первый взнос, округление и график платежей." };

export default function PublicCalculator() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="page-enter mx-auto w-full max-w-6xl flex-1 px-4 py-10">
        <span className="inline-block rounded-full bg-white/85 px-3.5 py-1 text-xs font-semibold text-[#138a40] shadow-sm dark:bg-[#13221c] dark:text-emerald-300">
          Бесплатный инструмент
        </span>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">
          Калькулятор рассрочки с наценкой
        </h1>
        <p className="muted mb-7 mt-2 max-w-2xl text-sm sm:text-base">
          Посчитайте наценку, сумму договора и ежемесячный платёж. Расчёт тот же, что и при оформлении договора в Горасчёте.
        </p>
        <Calculator />
        <section className="mt-10 grid gap-4 md:grid-cols-2">
          <div className="card sber-pastel-mint">
            <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Как считается</h2>
            <ol className="muted mt-2.5 list-inside list-decimal space-y-1.5 text-sm">
              <li>База наценки = остаток после взноса (или цена товара).</li>
              <li>Наценка = база × ставка (× срок, если ставка помесячная).</li>
              <li>Сумма договора = цена + наценка.</li>
              <li>Платёж = (сумма договора − взнос) ÷ срок; разница от округления — в последний платёж.</li>
            </ol>
          </div>
          <div className="card sber-pastel-sky flex flex-col justify-between">
            <div>
              <h2 className="text-base font-bold text-[#0d2118] dark:text-white">Чем отличается от кредита</h2>
              <p className="muted mt-2.5 text-sm leading-relaxed">
                Наценка известна в день сделки и больше не меняется: нет процентов на остаток и нет штрафов за просрочку. Продавец продаёт свой товар дороже, покупатель платит частями.
              </p>
            </div>
            <div className="mt-5">
              <Link href="/register" className="btn">Вести договоры в Горасчёте</Link>
            </div>
          </div>
        </section>
      </main>
      <footer className="mt-12 rounded-t-[28px] bg-[#161b1d] px-4 py-7 text-center text-xs text-slate-400">
        Горасчёт · учёт рассрочки по-честному
      </footer>
    </div>
  );
}
