import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import {
  getAllowedInitialAdminEmails,
  getCurrentPlatformAdmin,
  isInitialAdminSetupOpen,
} from "@/lib/adminAuth";
import { adminInitialSetupAction, adminLoginAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Вход · Панель управления · ГораСчёт" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; ok?: string; step?: string; email?: string }>;
}) {
  const sp = await searchParams;
  const admin = await getCurrentPlatformAdmin();
  if (admin) redirect("/admin");

  const setupOpen = await isInitialAdminSetupOpen();
  const allowedEmails = getAllowedInitialAdminEmails();
  const defaultEmail = sp.email ?? allowedEmails[0] ?? "";
  const needs2fa = sp.step === "2fa";

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div
        className="pointer-events-none absolute -top-40 left-1/2 h-[28rem] w-[52rem] -translate-x-1/2 rounded-full opacity-60 blur-3xl dark:opacity-25"
        style={{ background: "radial-gradient(circle, rgba(14,54,39,0.55) 0%, rgba(25,185,101,0.22) 50%, transparent 72%)" }}
      />
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>

      <div className="sber-pill page-enter mb-6 flex items-center gap-2.5 px-4 py-2 pr-5 font-bold tracking-tight text-[#0d2118] dark:text-white">
        <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl" />
        <span className="text-base">ГораСчёт</span>
        <span className="rounded-full bg-[#0e3627] px-2 py-0.5 text-[10px] font-bold tracking-wide text-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-300">
          ★ Панель управления
        </span>
      </div>

      <div className="page-enter relative w-full max-w-md">
        <div className="card rounded-[28px] p-6 sm:p-8">
          <div className="mb-5 flex items-center gap-3">
            <div
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl text-xl text-white shadow-sm"
              style={{ background: "linear-gradient(135deg, #0e3627 0%, #19a957 100%)" }}
              aria-hidden
            >
              {setupOpen ? "★" : "⚙"}
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
                {setupOpen ? "Первичная настройка" : "Панель управления"}
              </h1>
              <p className="muted text-sm">
                {setupOpen
                  ? "Создание первого супер-администратора ГораСчёт"
                  : "Вход только для администраторов платформы ГораСчёт"}
              </p>
            </div>
          </div>

          <Flash err={sp.err} ok={sp.ok} />

          {setupOpen ? (
            <>
              <div className="mb-4 rounded-2xl border border-emerald-300/70 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-950/40 dark:text-emerald-200">
                Одноразовая настройка отдельного аккаунта супер-администратора (изолирован от компаний и пользователей).
                {allowedEmails.length > 0 && (
                  <div className="mt-1 font-semibold">
                    Разрешённый e-mail: {allowedEmails.join(", ")}
                  </div>
                )}
              </div>

              <form action={adminInitialSetupAction} className="space-y-4">
                <label className="block">
                  <span className="label">E-mail администратора *</span>
                  <input
                    name="email"
                    type="email"
                    required
                    defaultValue={defaultEmail}
                    autoComplete="username"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">Имя *</span>
                  <input name="name" required minLength={2} placeholder="Например, Исмаил" className="input" />
                </label>
                <label className="block">
                  <span className="label">Пароль (от 10 символов) *</span>
                  <input
                    name="password"
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    placeholder="Минимум 10 символов"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">Повторите пароль *</span>
                  <input
                    name="confirmPassword"
                    type="password"
                    required
                    minLength={10}
                    autoComplete="new-password"
                    className="input"
                  />
                </label>
                <SubmitButton className="btn w-full py-3 text-sm">Создать супер-админа и войти</SubmitButton>
              </form>
            </>
          ) : (
            <>
              {needs2fa && !sp.err && (
                <div className="mb-4 rounded-2xl border border-sky-300/70 bg-sky-50 px-4 py-2.5 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-950/40 dark:text-sky-200">
                  Для этого аккаунта включена 2FA. Введите пароль и 6-значный код из Google Authenticator.
                </div>
              )}

              <form action={adminLoginAction} className="space-y-4">
                <label className="block">
                  <span className="label">E-mail администратора</span>
                  <input
                    name="email"
                    type="email"
                    required
                    defaultValue={sp.email ?? ""}
                    autoComplete="username"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">Пароль</span>
                  <input
                    name="password"
                    type="password"
                    required
                    autoComplete="current-password"
                    className="input"
                  />
                </label>
                <label className="block">
                  <span className="label">
                    {needs2fa ? "Код 2FA (Google Authenticator) *" : "Код 2FA (если включена)"}
                  </span>
                  <input
                    name="totpCode"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9\s-]{6,9}"
                    maxLength={9}
                    required={needs2fa}
                    autoFocus={needs2fa}
                    autoComplete="one-time-code"
                    placeholder="000 000"
                    className="input font-mono tracking-widest"
                  />
                </label>
                <SubmitButton className="btn w-full py-3 text-sm">Войти в панель управления</SubmitButton>
              </form>
            </>
          )}

          <p className="mt-6 text-center text-xs text-[#6b8577] dark:text-emerald-200/45">
            Защищённая зона: блокировка после 5 неудачных попыток, отдельные сессии и 2FA.
          </p>
        </div>
      </div>
    </div>
  );
}
