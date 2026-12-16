import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { PublicHeader } from "@/components/PublicHeader";
import { PLANS } from "@/lib/plans";

export const dynamic = "force-dynamic";

const FEATURES: [string, string, string][] = [
  ["∑", "График считается сам", "Цена, взнос, срок — и готов график с фиксированной наценкой. Тарифы по срокам и доле взноса, округление платежей."],
  ["✆", "Напоминания в WhatsApp", "За день и в день платежа, о просрочке — бережно и в рамках закона. Ссылкой в один клик или автоматически через провайдера."],
  ["⚑", "Должники как на ладони", "Дни просрочки, обещания оплатить, история разговоров. Ни один долг не потеряется."],
  ["⊘", "Общий чёрный список", "Узнайте до сделки, если человек не платил в другой компании. С согласия клиента."],
  ["↗", "Прибыль одной цифрой", "Маржа из оплат минус доля инвесторов и расходы. И сколько денег можно забрать прямо сейчас."],
  ["▣", "Кассы и расходы", "Наличные, карты, переводы между кассами, расходы по категориям, зарплата сотрудников."],
  ["◇", "Инвесторы", "Партнёрство по прибыли: инвестор видит свои вложения и долю в личном кабинете."],
  ["☺", "Кабинет клиента", "Клиент открывает свой график по ссылке — меньше одинаковых вопросов."],
  ["▧", "Витрина и заявки", "Каталог с расчётом платежа и QR-код для зала. Заявки с оценкой риска, API и вебхуки для 1С."],
  ["♟", "Сотрудники и права", "Кассир — своя касса, менеджер — свои клиенты, закупочные цены — только владелец. Журнал всех действий."],
  ["⇅", "Данные всегда ваши", "Выгрузка всей базы в Excel в любой момент. Перенос договоров из тетради с уже внесёнными оплатами."],
  ["◐", "Как приложение", "Работает с телефона и компьютера, ставится на экран «Домой», светлая и тёмная тема."],
];

export default async function Landing() {
  if (await getCurrentUser()) redirect("/dashboard");
  return (
    <div className="min-h-screen overflow-hidden">
      <PublicHeader />
      <section className="relative mx-auto max-w-6xl px-4 pb-16 pt-14 text-center sm:pt-24">
        <div className="pointer-events-none absolute left-1/2 top-0 -z-10 h-[28rem] w-[56rem] -translate-x-1/2 rounded-full bg-brand-300/30 blur-3xl dark:bg-brand-700/20" />
        <span className="page-enter inline-block rounded-full bg-brand-50 px-3 py-1 text-xs font-medium text-brand-800 dark:bg-brand-900/40 dark:text-brand-200">Рассрочка без процентов и штрафов</span>
        <h1 className="page-enter mx-auto mt-5 max-w-3xl text-4xl font-semibold tracking-tight sm:text-6xl">Учёт рассрочки — <span className="bg-gradient-to-r from-brand-600 to-indigo-500 bg-clip-text text-transparent">спокойно и честно</span></h1>
        <p className="page-enter muted mx-auto mt-5 max-w-2xl text-lg">Договоры, график платежей, кассы, должники и напоминания в одной программе. Наценка фиксируется в день сделки и не растёт — как и положено в мурабахе.</p>
        <div className="page-enter mt-8 flex flex-wrap justify-center gap-3">
          <Link href="/register" className="btn px-6 py-3 text-base">Попробовать {process.env.TRIAL_DAYS ?? 7} дней бесплатно</Link>
          <Link href="/kalkulyator" className="btn-sec px-6 py-3 text-base">Посчитать рассрочку</Link>
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 pb-16">
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(([icon, title, text]) => (
            <div key={title} className="card card-hover">
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-xl text-brand-700 dark:bg-brand-900/40 dark:text-brand-300">{icon}</div>
              <h3 className="font-semibold">{title}</h3>
              <p className="muted mt-1 text-sm">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-6xl px-4 pb-20">
        <h2 className="mb-6 text-center text-2xl font-semibold tracking-tight">Тарифы зависят от числа активных договоров</h2>
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Object.values(PLANS).map((p) => (
            <div key={p.id} className={"card card-hover " + (p.id === "business" ? "ring-2 ring-brand-500" : "")}>
              <div className="font-semibold">{p.name}</div>
              <div className="mt-2 text-2xl font-semibold">{p.priceRub.toLocaleString("ru-RU")} ₽<span className="muted text-sm font-normal">/мес</span></div>
              <ul className="muted mt-3 space-y-1 text-sm">
                <li>до {p.contracts} активных договоров</li>
                <li>{p.staff === 0 ? "только владелец" : p.staff > 1000 ? "сотрудники без лимита" : "до " + p.staff + " сотрудников"}</li>
                <li>{p.cashboxes > 1000 ? "кассы без лимита" : "до " + p.cashboxes + " касс"}</li>
                {p.autoReminders && <li>автонапоминания</li>}
                {p.storefront && <li>витрина и заявки</li>}
                {p.api && <li>API и вебхуки</li>}
              </ul>
            </div>
          ))}
        </div>
        <p className="muted mt-4 text-center text-xs">Закрытые договоры не считаются. Пробный период — на любом тарифе.</p>
      </section>
      <footer className="muted border-t border-slate-200 py-8 text-center text-sm dark:border-slate-800">Горасчёт · учёт рассрочки по-честному · <Link className="link" href="/developers">API</Link></footer>
    </div>
  );
}
