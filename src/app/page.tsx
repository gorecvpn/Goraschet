import Link from "next/link";
import { getCurrentUser } from "@/lib/auth";
import { ThemeToggle } from "@/components/ThemeToggle";

export const dynamic = "force-dynamic";

type Pastel = "lavender" | "sky" | "peach" | "mint";

const FEATURES: [string, string, string, Pastel][] = [
  ["∑", "График считается сам", "Цена, взнос, срок — и готов график ежемесячных платежей с фиксированной наценкой. Без процентов и пеней.", "lavender"],
  ["▤", "Договор Мурабаха в PDF", "Печатный договор с графиком платежей и реквизитами компании — в один клик.", "sky"],
  ["₽", "Приём оплат", "Полные и частичные оплаты, выбор кассы, автоматический пересчёт остатка по графику.", "peach"],
  ["⚑", "Должники как на ладони", "Дни просрочки, обещания оплатить и история разговоров. Ни один долг не потеряется.", "mint"],
  ["✆", "Вежливые напоминания", "За день, в день платежа и о просрочке — в WhatsApp или Telegram, бережно и в рамках закона.", "lavender"],
  ["⊘", "Чёрный список", "Отметьте недобросовестного клиента — система предупредит при новом договоре.", "sky"],
  ["↗", "Прибыль одной цифрой", "Маржа из оплат минус доли инвесторов и расходы. Видно, сколько денег можно забрать.", "peach"],
  ["▣", "Кассы и отчёты", "Наличные, карты, переводы между кассами, расходы и наглядные отчёты за любой период.", "mint"],
  ["◇", "Инвесторы", "Партнёрство по прибыли без процентов: учёт вложений и долей по каждому договору.", "lavender"],
  ["⇆", "Поставщики и зарплаты", "Долги поставщикам, выплаты и зарплаты сотрудников в одном месте.", "sky"],
  ["♟", "Сотрудники и журнал", "Роли: владелец, менеджер, кассир, взыскатель. Журнал всех действий в системе.", "peach"],
  ["⇅", "Данные всегда ваши", "Выгрузка базы в Excel в любой момент и импорт договоров из тетради с уже внесёнными оплатами.", "mint"],
];

const PASTEL_ICON: Record<Pastel, string> = {
  lavender: "bg-indigo-100 text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-300",
  sky: "bg-sky-100 text-sky-700 dark:bg-sky-900/50 dark:text-sky-300",
  peach: "bg-orange-100 text-orange-700 dark:bg-orange-900/50 dark:text-orange-300",
  mint: "bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300",
};

const STEPS: [string, string, string][] = [
  ["01", "Клиент и договор", "Внесите клиента, проверьте по чёрному списку и оформите договор Мурабаха с графиком."],
  ["02", "Оплаты и напоминания", "Принимайте платежи в кассу, а система напомнит клиенту о сроке в WhatsApp или Telegram."],
  ["03", "Прибыль и отчёты", "Смотрите реальную прибыль, доли инвесторов, расходы и остатки касс в отчётах."],
];

const FAQ: [string, string][] = [
  ["Это халяльно?", "Да. Работа строится по модели Мурабаха: наценка фиксируется в день сделки и больше не меняется — 0% годовых, без штрафов, пеней и скрытых процентов."],
  ["Можно ли перенести старые договоры?", "Да. Импортируйте договоры из таблицы или внесите вручную вместе с уже полученными оплатами."],
  ["Кто видит деньги компании?", "Только те, кому вы дали права. Кассир видит свою кассу, менеджер — своих клиентов, взыскатель — должников."],
  ["Работает ли с телефона?", "Да. ГораСчёт удобно работает с телефона и компьютера, есть светлая и тёмная тема."],
];

const PLANS: { id: string; name: string; price: string; bullets: string[] }[] = [
  { id: "mini", name: "Мини", price: "990", bullets: ["до 15 активных договоров", "только владелец", "до 2 касс"] },
  { id: "standard", name: "Стандарт", price: "3 990", bullets: ["до 85 активных договоров", "до 3 сотрудников", "до 3 касс", "автонапоминания"] },
  { id: "business", name: "Бизнес", price: "9 990", bullets: ["до 300 активных договоров", "до 7 сотрудников", "до 10 касс", "автонапоминания"] },
  { id: "pro", name: "Про", price: "19 990", bullets: ["до 1 000 активных договоров", "сотрудники без лимита", "кассы без лимита", "автонапоминания"] },
  { id: "network", name: "Сеть", price: "34 900", bullets: ["до 3 000 активных договоров", "сотрудники без лимита", "кассы без лимита", "автонапоминания"] },
];

export default async function Landing() {
  const user = await getCurrentUser().catch(() => null);

  return (
    <div className="min-h-screen overflow-x-clip">
      <header className="sticky top-0 z-40 px-3 pt-3">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <Link href="/" className="sber-pill flex items-center gap-2 px-3 py-1.5">
            <img src="/icon.svg" alt="" className="h-7 w-7 rounded-lg" />
            <span className="font-extrabold tracking-tight text-[#0d2118] dark:text-white">ГораСчёт</span>
          </Link>
          <nav className="sber-pill hidden items-center gap-1 px-2 py-1.5 text-sm md:flex">
            {[["#features", "Возможности"], ["#how", "Как работает"], ["#pricing", "Тарифы"], ["#faq", "Вопросы"]].map(([href, label]) => (
              <a key={href} href={href} className="rounded-full px-3.5 py-1.5 font-medium text-[#355245] transition hover:bg-emerald-50 hover:text-[#0d2118] dark:text-emerald-100/80 dark:hover:bg-emerald-900/40 dark:hover:text-white">
                {label}
              </a>
            ))}
          </nav>
          <div className="sber-pill flex items-center gap-1.5 p-1.5">
            <div className="hidden sm:block"><ThemeToggle /></div>
            {user ? (
              <Link href="/dashboard" className="btn rounded-full px-4 py-1.5 text-xs sm:px-5 sm:py-2 sm:text-sm">Открыть кабинет</Link>
            ) : (
              <>
                <Link href="/login" className="btn-sec rounded-full px-4 py-1.5 text-xs sm:px-5 sm:py-2 sm:text-sm">Войти</Link>
                <Link href="/register" className="btn hidden rounded-full px-4 py-1.5 text-xs sm:inline-flex sm:px-5 sm:py-2 sm:text-sm">Создать кабинет</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="relative mx-auto max-w-6xl px-4 pb-12 pt-10 sm:pb-16 sm:pt-16">
        <div
          className="pointer-events-none absolute -top-24 right-0 -z-10 h-[26rem] w-[36rem] rounded-full opacity-60 blur-3xl dark:opacity-25"
          style={{ background: "radial-gradient(circle, rgba(25,185,101,0.34) 0%, rgba(18,181,166,0.16) 50%, transparent 72%)" }}
        />
        <div className="grid items-center gap-10 lg:grid-cols-12">
          <div className="page-enter lg:col-span-7">
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-500/20 bg-white/85 px-3.5 py-1.5 text-xs font-semibold text-[#116b35] shadow-sm backdrop-blur dark:border-emerald-400/20 dark:bg-[#13221c] dark:text-emerald-300">
              <span className="h-2 w-2 rounded-full bg-[#19b965]" />
              Мурабаха · 0% годовых · без штрафов и пеней
            </span>
            <h1 className="mt-5 text-4xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-5xl lg:text-[56px] lg:leading-[1.06]">
              ГораСчёт{" "}
              <span className="bg-gradient-to-r from-[#21a038] via-[#19b965] to-[#12b5a6] bg-clip-text text-transparent">впечатляет</span>{" "}
              порядком
            </h1>
            <p className="muted mt-5 max-w-xl text-base leading-relaxed sm:text-lg">
              Халяльный учёт рассрочки: договоры, график платежей, оплаты, должники, кассы, инвесторы и прибыль в одной системе. Наценка фиксируется в день сделки и не растёт.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              {user ? (
                <Link href="/dashboard" className="btn flex-col items-start rounded-[20px] px-6 py-3.5 text-left">
                  <span className="text-sm font-bold sm:text-base">Открыть кабинет</span>
                  <span className="text-[11px] font-medium text-white/85">вы уже вошли</span>
                </Link>
              ) : (
                <>
                  <Link href="/register" className="btn flex-col items-start rounded-[20px] px-6 py-3.5 text-left">
                    <span className="text-sm font-bold sm:text-base">Начать работу</span>
                    <span className="text-[11px] font-medium text-white/85">запуск за 2 минуты</span>
                  </Link>
                  <Link href="/login" className="btn-sec flex-col items-start rounded-[20px] px-6 py-3.5 text-left">
                    <span className="text-sm font-bold text-[#0d2118] dark:text-white sm:text-base">Войти</span>
                    <span className="text-[11px] font-semibold text-[#158f48] dark:text-emerald-400">в свой кабинет →</span>
                  </Link>
                </>
              )}
            </div>
          </div>

          <div className="relative mx-auto w-full max-w-md lg:col-span-5 lg:max-w-none">
            <div className="sber-banner sber-float p-6 sm:p-7">
              <div className="relative z-10 flex items-center justify-between gap-2">
                <span className="rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200 backdrop-blur">Договор №104 · Активен</span>
                <span className="text-xs font-semibold text-emerald-300">0% штрафов</span>
              </div>
              <div className="relative z-10 mt-5">
                <div className="text-xs text-emerald-100/70">Ежемесячный платёж</div>
                <div className="mt-1 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">16 500 ₽</div>
                <div className="mt-4 flex items-center gap-2 text-xs text-emerald-100/80">
                  <span>Оплачено 8 из 12</span><span>·</span><span className="font-semibold text-emerald-300">67%</span>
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
                <div className="muted text-[11px] font-medium">Должники</div>
                <div className="mt-1 text-lg font-extrabold tracking-tight text-[#0d2118] tabular-nums dark:text-white">3 клиента</div>
                <div className="mt-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">напоминания отправлены</div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-12 sm:py-16">
        <div className="mb-10 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">Что входит в ГораСчёт</h2>
          <p className="muted mx-auto mt-2.5 max-w-2xl text-sm sm:text-base">Всё для учёта рассрочки и финансов компании — без сложных настроек.</p>
        </div>
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map(([icon, title, text, pastel]) => (
            <div key={title} className={"card card-hover group flex flex-col justify-between sber-pastel-" + pastel}>
              <div>
                <h3 className="text-base font-bold tracking-tight text-[#0d2118] dark:text-white">{title}</h3>
                <p className="muted mt-2 text-xs leading-relaxed sm:text-sm">{text}</p>
              </div>
              <div className="mt-5 flex items-center justify-end">
                <div className={"flex h-12 w-12 items-center justify-center rounded-2xl text-xl shadow-sm transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3 " + PASTEL_ICON[pastel]}>{icon}</div>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-8">
        <div className="sber-banner p-7 sm:p-10">
          <div className="relative z-10 grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <span className="inline-block rounded-full bg-white/12 px-3 py-1 text-xs font-semibold text-emerald-200">Как это работает</span>
              <h2 className="mt-4 text-2xl font-extrabold tracking-tight sm:text-4xl">От договора до прибыли — в одной системе</h2>
              <p className="mt-3 max-w-xl text-sm leading-relaxed text-emerald-100/80 sm:text-base">
                Каждая цифра связана: оплата сразу меняет график, кассу, долг клиента и прибыль компании.
              </p>
              <div className="mt-6">
                <Link href={user ? "/dashboard" : "/register"} className="btn rounded-2xl px-6 py-3">{user ? "Открыть кабинет" : "Создать кабинет"}</Link>
              </div>
            </div>
            <div className="grid gap-3 lg:col-span-6">
              {STEPS.map(([n, t, d]) => (
                <div key={n} className="rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur">
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold text-emerald-300">{n}</span>
                    <span className="font-bold">{t}</span>
                  </div>
                  <p className="mt-1 text-sm text-emerald-100/80">{d}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Тарифы */}
      <section id="pricing" className="mx-auto max-w-6xl scroll-mt-24 px-4 pb-20 pt-14">
        <div className="mb-8 text-center">
          <h2 className="text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">
            Тарифы зависят от активных договоров
          </h2>
          <p className="muted mt-2 text-sm">Закрытые договоры не считаются.</p>
        </div>
        <div className="stagger grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {PLANS.map((p) => {
            const popular = p.id === "business";
            return (
              <div key={p.id} className={"card card-hover relative flex flex-col justify-between " + (popular ? "ring-2 ring-[#19b965] sber-pastel-mint" : "")}>
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-base font-bold text-[#0d2118] dark:text-white">{p.name}</div>
                    {popular && <span className="rounded-full bg-[#19b965] px-2.5 py-0.5 text-[10px] font-bold text-white">Популярный</span>}
                  </div>
                  <div className="mt-3 text-2xl font-extrabold tracking-tight tabular-nums text-[#0d2118] dark:text-white">
                    {p.price} ₽<span className="muted text-xs font-medium">/мес</span>
                  </div>
                  <ul className="muted mt-4 space-y-1.5 text-xs sm:text-sm">
                    {p.bullets.map((b) => <li key={b}>✓ {b}</li>)}
                    <li>✓ договоры Мурабаха с PDF и графиком</li>
                    <li>✓ оплаты, должники, прибыль и отчёты</li>
                    <li>✓ чёрный список, выгрузка и импорт</li>
                  </ul>
                </div>
                <Link href={user ? "/dashboard" : "/register"} className={"mt-5 w-full " + (popular ? "btn btn-sm py-2" : "btn-sec btn-sm py-2")}>
                  {user ? "Открыть кабинет" : "Начать работу"}
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      <section id="faq" className="mx-auto max-w-3xl scroll-mt-24 px-4 py-12 sm:py-16">
        <h2 className="mb-8 text-center text-3xl font-extrabold tracking-tight text-[#0d2118] dark:text-white sm:text-4xl">Частые вопросы</h2>
        <div className="space-y-3">
          {FAQ.map(([q, a]) => (
            <details key={q} className="card group">
              <summary className="cursor-pointer list-none font-bold text-[#0d2118] dark:text-white">{q}</summary>
              <p className="muted mt-2 text-sm leading-relaxed">{a}</p>
            </details>
          ))}
        </div>
      </section>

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
            <a href="#features" className="transition hover:text-white">Возможности</a>
            <a href="#pricing" className="transition hover:text-white">Тарифы</a>
            <Link href="/login" className="transition hover:text-white">Вход</Link>
            <Link href="/register" className="font-semibold text-emerald-400 transition hover:text-emerald-300">Регистрация</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
