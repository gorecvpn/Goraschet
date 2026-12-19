import Link from "next/link";
import { prisma } from "@/lib/db";
import { PublicShell } from "@/components/PublicShell";
import { Flash } from "@/components/Flash";
import { SubmitButton } from "@/components/SubmitButton";
import { Badge } from "@/components/ui";
import { ROLE_LABEL } from "@/lib/access";
import { formatDate } from "@/lib/dates";
import { acceptStaffInvite } from "./actions";

export const metadata = { title: "Приглашение в команду" };

export default async function StaffInvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ err?: string }>;
}) {
  const [{ token }, sp] = await Promise.all([params, searchParams]);
  const invite = await prisma.staffInvite.findUnique({
    where: { token },
    include: { org: { select: { name: true } } },
  });

  const now = new Date();
  const invalid = !invite || Boolean(invite.usedAt) || Boolean(invite.revokedAt) || invite.expiresAt < now;

  return (
    <PublicShell org={invite?.org.name ?? "ГораСчёт"}>
      <div className="mx-auto max-w-md">
        <div className="card rounded-[28px] p-6 sm:p-8">
          {invalid ? (
            <div className="space-y-3 text-center">
              <h1 className="text-xl font-extrabold text-[#0d2118] dark:text-white">
                Ссылка недействительна
              </h1>
              <p className="muted text-sm">
                Приглашение уже использовано, отозвано или истекло. Попросите владельца компании создать новую ссылку в разделе «Сотрудники».
              </p>
              <div className="pt-2">
                <Link href="/login" className="btn inline-block">
                  Перейти ко входу
                </Link>
              </div>
            </div>
          ) : (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Badge tone="green">{ROLE_LABEL[invite.role]}</Badge>
                <span className="muted text-xs">Действует до {formatDate(invite.expiresAt)}</span>
              </div>
              <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
                {invite.org.name}
              </h1>
              <p className="muted mb-5 text-sm">
                Заполните данные ниже, чтобы создать аккаунт сотрудника и сразу войти в кабинет.
              </p>
              <Flash err={sp.err} />
              <form action={acceptStaffInvite.bind(null, token)} className="space-y-3.5">
                <label className="block">
                  <span className="label">Ваше имя</span>
                  <input name="name" required placeholder="Например: Магомед" className="input" />
                </label>
                <label className="block">
                  <span className="label">E-mail (логин для входа)</span>
                  <input name="email" type="email" required autoComplete="username" className="input" />
                </label>
                <label className="block">
                  <span className="label">Телефон</span>
                  <input name="phone" placeholder="+7 928 000-00-00" className="input" />
                </label>
                <label className="block">
                  <span className="label">Пароль (от 8 символов)</span>
                  <input
                    name="password"
                    type="password"
                    minLength={8}
                    required
                    autoComplete="new-password"
                    className="input"
                  />
                </label>
                <SubmitButton className="btn w-full py-3 text-sm">
                  Принять приглашение и войти
                </SubmitButton>
              </form>
              <p className="muted mt-4 text-center text-xs">
                Уже есть аккаунт? <Link href="/login" className="link">Войти</Link>
              </p>
            </>
          )}
        </div>
      </div>
    </PublicShell>
  );
}
