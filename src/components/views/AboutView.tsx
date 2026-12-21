import { Badge, Card, PageHeader } from "@/components/ui";
import { AboutRatingModal } from "@/components/AboutRatingModal";
import { AppLink } from "@/components/AppNavigationContext";
import pkg from "../../../package.json";

/**
 * Единый экран «О приложении» для онлайн-кабинета (/about)
 * и офлайн-оболочки (/offline?tab=about).
 */
export function AboutView({ version = pkg.version }: { version?: string }) {
  return (
    <div className="space-y-4">
      <PageHeader
        title="О приложении"
        subtitle="Информация о версии, поддержке и оценке ГораСчёта"
      />

      <section className="card overflow-hidden !p-0">
        <div
          className="flex flex-col items-center px-6 py-7 text-center text-white sm:flex-row sm:text-left"
          style={{ background: "linear-gradient(135deg, #22C55E 0%, #16B364 52%, #0EA66E 100%)" }}
        >
          <img
            src="/icon.svg"
            alt="ГораСчёт"
            className="h-20 w-20 shrink-0 rounded-[22px] shadow-[0_12px_32px_rgba(6,52,29,0.28)]"
          />
          <div className="mt-4 sm:ml-5 sm:mt-0">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <h2 className="text-2xl font-bold tracking-tight">ГораСчёт</h2>
              <span className="rounded-full bg-white/20 px-2.5 py-0.5 text-xs font-semibold backdrop-blur-sm">
                v{version}
              </span>
            </div>
            <p className="mt-1 text-sm text-emerald-50/95">
              Учёт рассрочки без процентов и штрафов: клиенты, договоры, график платежей, кассы, должники и напоминания.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">Офлайн-режим</Badge>
            <Badge tone="slate">Версия {version}</Badge>
          </div>
          <AboutRatingModal />
        </div>
      </section>

      <Card title="Поддержка и контакты">
        <div className="divide-y divide-[#0f2d1e]/[0.06] text-sm dark:divide-emerald-400/10">
          <div className="flex items-center justify-between gap-3 py-3 first:pt-0">
            <div>
              <div className="font-medium text-[#0d2118] dark:text-white">Электронная почта</div>
              <div className="muted text-xs">Вопросы по работе сервиса и техподдержка</div>
            </div>
            <a
              href="mailto:support@goraschet.ru"
              className="font-semibold text-[#148f47] hover:underline dark:text-emerald-400"
            >
              support@goraschet.ru
            </a>
          </div>
          <div className="flex items-center justify-between gap-3 py-3">
            <div>
              <div className="font-medium text-[#0d2118] dark:text-white">Официальный сайт</div>
              <div className="muted text-xs">Личный кабинет и документация</div>
            </div>
            <a
              href="https://goraschet.ru"
              target="_blank"
              rel="noreferrer"
              className="font-semibold text-[#148f47] hover:underline dark:text-emerald-400"
            >
              goraschet.ru
            </a>
          </div>
          <div className="flex items-center justify-between gap-3 py-3 last:pb-0">
            <div>
              <div className="font-medium text-[#0d2118] dark:text-white">Безопасность и уведомления</div>
              <div className="muted text-xs">Face ID / ПИН-код, push-уведомления и звук</div>
            </div>
            <AppLink
              href="/settings?tab=security"
              className="font-semibold text-[#148f47] hover:underline dark:text-emerald-400"
            >
              Настройки →
            </AppLink>
          </div>
        </div>
      </Card>
    </div>
  );
}
