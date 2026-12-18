import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { getFeatureFlags } from "@/lib/featureFlags";
import { MaintenanceScreen } from "@/components/MaintenanceScreen";
import { PublicHeader } from "@/components/PublicHeader";
import { PLANS } from "@/lib/plans";
import { PwaInstallPrompt } from "@/components/PwaInstallPrompt";

export const dynamic = "force-dynamic";

type Pastel = "lavender" | "sky" | "peach" | "mint";

const FEATURES: [string, string, string, Pastel][] = [
  ["∑", "График считается сам", "Цена, взнос, срок — и готов график с фиксированной наценкой. Тарифы по срокам и доле взноса, округление платежей.", "lavender"],
  ["✆", "Напоминания в WhatsApp", "За день и в день платежа, о просрочке — бережно и в рамках закона. Ссылкой в один клик или автоматически.", "sky"],
  ["⚑", "Должники как на ладони", "Дни просрочки, обещания оплатить, история разговоров и приоритет обзвона. Ни один долг не потеряется.", "peach"],
  ["↗", "Прибыль одной цифрой", "Маржа из оплат минус доля инвесторов и расходы. Видно, сколько денег можно забрать прямо сейчас.", "mint"],
  ["◇", "Инвесторы и пул капитала", "Партнёрство по прибыли без процентов: по договорам или общим пулом. У инвестора свой кабинет по ссылке.", "lavender"],
  ["☺", "Кабинет клиента", "Клиент открывает свой график по личной ссылке и пишет обращения прямо из кабинета.", "sky"],
  ["▧", "Витрина и заявки", "Каталог с расчётом платежа и QR-код для зала. Заявки с оценкой риска, API и вебхуки для 1С.", "peach"],
  ["▣", "Кассы, расходы и поставщики", "Наличные, карты, переводы между кассами, учёт долгов поставщикам и зарплаты сотрудников.", "mint"],
  ["⊘", "Общий чёрный список", "Узнайте до сделки, если человек не платил в другой компании. Работает с согласия клиента.", "lavender"],
  ["♟", "Сотрудники и права", "Кассир — своя касса, менеджер — свои клиенты, взыскатель — должники. Журнал всех действий.", "sky"],
  ["⇅", "Данные всегда ваши", "Выгрузка всей базы в Excel в любой момент. Перенос договоров из тетради с уже внесёнными оплатами.", "peach"],
  ["◐", "Как приложение", "Работает с телефона и компьютера, ставится на экран «Домой», светлая и тёмная тема.", "mint"],
];

const PASTEL_ICON: Record<Pastel, string> = {
  lavender: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300",
  peach: "bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300",
  mint: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
};

export default async function Landing() {
  const flags = await getFeatureFlags();
  if (flags.maintenanceMode) return <MaintenanceScreen message={flags.maintenanceMessage} />;
  if (await getCurrentUser()) redirect("/dashboard");
  const trialDays = process.env.TRIAL_DAYS ?? 7;

  return (
    <div className="min-h-screen overflow-x-clip">
      <PublicHeader />

      {/* Hero в стиле СберПрайма 2026 */}
      <section className="relative mx-auto max-w-6xl px-4 pb-12 pt-10 sm:pb-16 sm:pt-16">
        <div
          className="pointer-events-none absolute -top-24 right-0 -z-10 h-[26rem] w-[36rem] rounded-full opacity-60 blur-3xl dark:opacity-25"
          style={{ background: "radial-gradient(circle, rgba(25,185,101,0.34) 0%, rgba(18,181,166,0.16) 50%, transparent 72%)" }}
        />

        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="page-enter lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#116b35] shadow-sm backdrop-blur dark:border-emerald-400/20 dark:bg-[#13221c] dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-[#19b965]" />
              Рассрочка без процентов и штрафов · Мурабаха
            </span>

            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
              ГораСчёт{" "}
              <span className="bg-gradient-to-r from-[#21a038] via-[#19b965] to-[#12b5a6] bg-clip-text text-transparent">
                впечатляет
              </span>{" "}
              порядком
            </h1>

            <p className="muted mt-5 max-w-xl text-base leading-relaxed sm:text-lg">
              Договоры, график платежей, кассы, инвесторы, должники и кабинет клиента в одной системе. Наценка фиксируется в день сделки и не растёт — всё прозрачно и по-честному.
            </p>

            {/* Двухстрочные кнопки в стиле Сбера */}
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/register" className="btn flex-col items-start rounded-[20px] px-6 py-3.5 text-left">
                <span className="text-sm font-bold sm:text-base">Попробовать {trialDays} дней за 0 ₽</span>
                <span className="text-[11px] font-medium text-white/85">без карты · запуск за 2 минуты</span>
              </Link>
              <Link href="/kalkulyator" className="btn-sec flex-col items-start rounded-[20px] px-6 py-3.5 text-left">
                <span className="text-sm font-bold text-[#0d2118] dark:text-white sm:text-base">Посчитать рассрочку</span>
                <span className="text-[11px] font-semibold text-[#158f48] dark:text-emerald-400">бесплатный калькулятор →</span>
              </Link>
            </div>
          </div>

          {/* Живые парящие карточки-превью справа */}
          <div className="relative mx-auto w-full max-w-md lg:col-span-5 lg:max-w-none">
            <div className="relative rounded-[32px] p-1">
              <div className="sber-banner sber-float p-6 sm:p-7">
                <div className="relative z-10 flex items-center justify-between gap-2">
                  <span className="rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200 backdrop-blur">
                    Договор №104 · Активен
                  </span>
                  <span className="text-xs font-semibold text-emerald-300">0% штрафов</span>
                </div>
                <div className="relative z-10 mt-5">
                  <div className="text-xs text-emerald-100/70">Ежемесячный платёж</div>
                  <div className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">16 500 ₽</div>
                  <div className="mt-2 flex items-center gap-2 text-xs text-emerald-100/80">
                    <span>Оплачено 4 из 6 платежей</span>
                    <span>·</span>
                    <span className="font-semibold text-emerald-300">67%</span>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/15">
                    <div className="h-full w-2/3 rounded-full bg-gradient-to-r from-[#21a038] via-[#19b965] to-[#5eead4]" />
                  </div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3">
                <div className="card sber-pastel-mint sber-float-slow p-4">
                  <div className="muted text-[11px] font-medium">Прибыль за месяц</div>
                  <div className="mt-1 text-lg font-extrabold tracking-tight text-[#138a40] tabular-nums dark:text-emerald-400">+284 000 ₽</div>
                  <div className="muted mt-0.5 text-[11px]">чистая маржа</div>
                </div>
                <div className="card sber-pastel-sky sber-float p-4" style={{ animationDelay: "0.8s" }}>
                  <div className="muted text-[11px] font-medium">Доля инвестора</div>
                  <div className="mt-1 text-lg font-extrabold tracking-tight text-[#0d2118] tabular-nums dark:text-white">Кабинет 24/7</div>
                  <div className="mt-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">по личной ссылке</div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Горизонтальная акцентная полоса как у СберПрайма */}
        <div className="page-enter mt-10 flex flex-wrap items-center justify-between gap-4 rounded-[24px] border border-[#0f2d1e]/[0.06] bg-gradient-to-r from-white via-[#f2fdf7] to-[#dcf9ea] p-5 shadow-[0_8px_30px_rgba(15,45,30,0.05)] dark:border-emerald-400/15 dark:from-[#121f1a] dark:via-[#12261e] dark:to-[#0f2c22] sm:px-7">
          <div>
            <div className="text-base font-bold text-[#0d2118] dark:text-white">
              Покупатель, сотрудники и инвестор — в единой экосистеме
            </div>
            <div className="muted mt-0.5 text-sm">
              Витрина с QR-кодом для зала, приём оплат в один клик и прозрачные отчёты без таблиц Excel.
            </div>
          </div>
          <Link href="/register" className="link flex items-center gap-1 whitespace-nowrap text-sm font-bold">
            Создать компанию →
          </Link>
        </div>
      </section>

      {/* Пастельные карточки возможностей как на 04-public-cards.png */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-12 sm:py-16">
        <div className="mb-10 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">
            Что входит в ГораСчёт
          </h2>
          <p className="muted mx-auto mt-2.5 max-w-2xl text-sm sm:text-base">
            Все инструменты для работы магазина рассрочки уже внутри — без сложных настроек и скрытых комиссий.
          </p>
        </div>

        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(([icon, title, text, pastel]) => (
            <div key={title} className={"card card-hover group flex flex-col justify-between sber-pastel-" + pastel}>
              <div>
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-base font-bold tracking-tight text-[#0d2118] dark:text-white">{title}</h3>
                  <span className="text-sm font-bold text-[#567164] transition-transform duration-200 group-hover:translate-x-1 group-hover:text-[#158f48] dark:text-emerald-300/70" aria-hidden>
                    ›
                  </span>
                </div>
                <p className="muted mt-2 text-xs leading-relaxed sm:text-sm">{text}</p>
              </div>
              <div className="mt-5 flex items-center justify-end">
                <div className={"flex h-12 w-12 items-center justify-center rounded-2xl text-xl shadow-sm transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 " + PASTEL_ICON[pastel]}>
                  {icon}
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Тёмный изумрудный баннер как у Сбера */}
      <section className="mx-auto max-w-6xl px-4 py-8">
        <div className="sber-banner p-7 sm:p-10">
          <div className="relative z-10 grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <span className="inline-block rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200">
                Схема работы без лишних звонков
              </span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-4xl">
                Одна сделка — три удобных кабинета
              </h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-emerald-100/80 sm:text-base">
                Покупатель оставляет заявку на витрине, менеджер оформляет договор и принимает оплаты, а клиент и инвестор видят свой график и прибыль по личной ссылке.
              </p>
              <div className="mt-6 flex flex-wrap gap-3">
                <Link href="/register" className="btn rounded-2xl px-6 py-3">Начать бесплатно</Link>
                <Link href="/me" className="inline-flex items-center justify-center rounded-2xl border border-emerald-300/35 bg-emerald-400/20 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-emerald-400/30">
                  Кабинет покупателя и продавца
                </Link>
                <Link href="/kalkulyator" className="inline-flex items-center justify-center rounded-2xl border border-white/20 bg-white/10 px-6 py-3 text-sm font-semibold text-white backdrop-blur transition hover:bg-white/18">
                  Калькулятор
                </Link>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3 lg:col-span-5 lg:grid-cols-1">
              {[
                ["01", "Покупатель и продавец", "Вход по телефону и PIN, 7-значный ID: покупайте в рассрочку у любого продавца — компании на бирже предложат условия.", "/me"],
                ["02", "Сотрудники", "Одобряют заявку, принимают оплаты в кассу и следят за сроками."],
                ["03", "Инвестор", "Видит вклад, долю фактической прибыли и доступный баланс 24/7."],
              ].map(([num, title, desc, href]) => (
                href ? (
                  <Link key={num} href={href} className="flex items-start gap-3 rounded-2xl border border-emerald-300/30 bg-white/[0.11] p-4 backdrop-blur-md transition hover:bg-white/[0.18]">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#19b965] text-xs font-extrabold text-white">{num}</span>
                    <div>
                      <div className="text-sm font-bold text-white">{title} →</div>
                      <div className="mt-0.5 text-xs text-emerald-100/80">{desc}</div>
                    </div>
                  </Link>
                ) : (
                <div key={num} className="flex items-start gap-3 rounded-2xl border border-white/12 bg-white/[0.07] p-4 backdrop-blur-md">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#19b965] text-xs font-extrabold text-white">
                    {num}
                  </span>
                  <div>
                    <div className="text-sm font-bold text-white">{title}</div>
                    <div className="mt-0.5 text-xs text-emerald-100/75">{desc}</div>
                  </div>
                </div>
                )
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Тарифы */}
      <section id="plans" className="mx-auto max-w-6xl px-4 pb-20 pt-14">
        <div className="mb-8 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">
            Тарифы зависят от активных договоров
          </h2>
          <p className="muted mt-2 text-sm">Закрытые договоры не считаются. Пробный период {trialDays} дней — на любом тарифе.</p>
        </div>

        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {Object.values(PLANS).map((p) => {
            const popular = p.id === "business";
            return (
              <div
                key={p.id}
                className={
                  "card card-hover relative flex flex-col justify-between " +
                  (popular ? "ring-2 ring-[#19b965] sber-pastel-mint" : "")
                }
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-base font-bold text-[#0d2118] dark:text-white">{p.name}</div>
                    {popular && (
                      <span className="rounded-full bg-[#19b965] px-2.5 py-0.5 text-[10px] font-bold text-white">
                        Популярный
                      </span>
                    )}
                  </div>
                  <div className="mt-3 text-2xl font-extrabold tracking-tight tabular-nums text-[#0d2118] dark:text-white">
                    {p.priceRub.toLocaleString("ru-RU")} ₽
                    <span className="muted text-xs font-medium">/мес</span>
                  </div>
                  <ul className="muted mt-4 space-y-1.5 text-xs sm:text-sm">
                    <li>✓ до {p.contracts} активных договоров</li>
                    <li>✓ {p.staff === 0 ? "только владелец" : p.staff > 1000 ? "сотрудники без лимита" : "до " + p.staff + " сотрудников"}</li>
                    <li>✓ {p.cashboxes > 1000 ? "кассы без лимита" : "до " + p.cashboxes + " касс"}</li>
                    {p.autoReminders && <li>✓ автонапоминания</li>}
                    {p.storefront && <li>✓ витрина и заявки</li>}
                    {p.api && <li>✓ API и вебхуки</li>}
                  </ul>
                </div>
                <Link href="/register" className={"mt-5 w-full " + (popular ? "btn btn-sm py-2" : "btn-sec btn-sm py-2")}>
                  Выбрать
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* Тёмный скруглённый футер как у Сбера */}
      <footer className="rounded-t-[32px] bg-[#161b1d] px-4 py-10 text-slate-300">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl" />
            <div>
              <div className="font-bold text-white">ГораСчёт</div>
              <div className="text-xs text-slate-400">Учёт рассрочки по-честному · без процентов и штрафов</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-4 text-sm text-slate-400">
            <Link href="/kalkulyator" className="transition hover:text-white">Калькулятор</Link>
            <Link href="/developers" className="transition hover:text-white">API</Link>
            <Link href="/login" className="transition hover:text-white">Вход</Link>
            <Link href="/register" className="font-semibold text-emerald-400 transition hover:text-emerald-300">Регистрация</Link>
          </div>
        </div>
      </footer>
      <PwaInstallPrompt />
    </div>
  );
}
