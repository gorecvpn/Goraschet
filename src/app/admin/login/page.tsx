import { redirect } from "next/navigation";
import { ThemeToggle } from "@/components/ThemeToggle";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { getCurrentUser, isSuperAdmin } from "@/lib/auth";
import { adminLoginAction, adminLogoutAction } from "../actions";

export const dynamic = "force-dynamic";

export const metadata = { title: "Вход · Панель управления · ГораСчёт" };

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ err?: string; error?: string; ok?: string }>;
}) {
  const sp = await searchParams;
  const u = await getCurrentUser();
  if (u && isSuperAdmin(u)) redirect("/admin");

  const forbidden = sp.error === "forbidden" || (!!u && !isSuperAdmin(u));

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
              ⚙
            </div>
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">Панель управления</h1>
              <p className="muted text-sm">Вход только для супер-администраторов ГораСчёт</p>
            </div>
          </div>

          <Flash err={sp.err} ok={sp.ok} />
          {forbidden && !sp.err && (
            <div className="mb-4 rounded-2xl border border-amber-300/70 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-500/30 dark:bg-amber-950/40 dark:text-amber-200">
              {u
                ? "Вы вошли как " + u.email + ". Доступ разрешён только супер-администраторам — войдите под учётной записью администратора."
                : "Доступ разрешён только супер-администраторам."}
            </div>
          )}

          <form action={adminLoginAction} className="space-y-4">
            <label className="block">
              <span className="label">E-mail администратора</span>
              <input name="email" type="email" required autoComplete="username" className="input" />
            </label>
            <label className="block">
              <span className="label">Пароль</span>
              <input name="password" type="password" required autoComplete="current-password" className="input" />
            </label>
            <SubmitButton className="btn w-full py-3 text-sm">Войти в панель управления</SubmitButton>
          </form>

          {u && (
            <form action={adminLogoutAction} className="mt-3">
              <SubmitButton className="btn-sec w-full">Выйти из текущего аккаунта</SubmitButton>
            </form>
          )}

          <p className="mt-6 text-center text-xs text-[#6b8577] dark:text-emerald-200/45">
            Защищённая зона. Все действия администратора записываются в журнал событий.
          </p>
        </div>
      </div>
    </div>
  );
}
