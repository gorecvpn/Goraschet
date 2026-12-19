import { ForgotPasswordForm } from "@/components/ForgotPasswordForm";

export const metadata = { title: "Восстановление пароля" };

export default function ForgotPasswordPage() {
  return (
    <div className="card rounded-[28px] p-6 sm:p-8">
      <h1 className="mb-1 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
        Восстановление пароля
      </h1>
      <p className="muted mb-6 text-sm">
        Сбросьте пароль через Telegram-бота компании или по одноразовому коду восстановления.
      </p>
      <ForgotPasswordForm />
    </div>
  );
}
