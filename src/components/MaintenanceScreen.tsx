import Link from "next/link";
import { DEFAULT_MAINTENANCE_MESSAGE } from "@/lib/featureFlagsPure";

export function MaintenanceScreen({ message }: { message?: string | null }) {
  const text = (message ?? "").trim() || DEFAULT_MAINTENANCE_MESSAGE;
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12">
      <div
        className="pointer-events-none absolute -top-36 left-1/2 h-[26rem] w-[48rem] -translate-x-1/2 rounded-full opacity-60 blur-3xl dark:opacity-25"
        style={{
          background:
            "radial-gradient(circle, rgba(25,185,101,0.28) 0%, rgba(245,158,11,0.16) 55%, transparent 72%)",
        }}
      />
      <div className="card relative w-full max-w-lg rounded-[28px] p-7 text-center sm:p-9">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 ring-1 ring-amber-500/25">
          <img src="/icon.svg" alt="" className="h-9 w-9 rounded-xl" />
        </div>
        <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
          ⚙ Технические работы
        </div>
        <h1 className="mt-4 text-2xl font-extrabold tracking-tight text-[#0d2118] dark:text-white">
          ГораСчёт · Технические работы
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#385747] dark:text-emerald-100/80">
          {text}
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <a href="" className="btn btn-sm">
            Обновить страницу
          </a>
        </div>
        <p className="muted mt-5 text-xs">
          Все договоры, оплаты и данные клиентов надёжно сохранены.
        </p>
      </div>
    </div>
  );
}

export function FeatureDisabledNotice({
  title,
  message,
  backHref,
  backLabel,
}: {
  title: string;
  message: string;
  backHref?: string;
  backLabel?: string;
}) {
  return (
    <div className="card mx-auto max-w-xl rounded-[28px] p-7 text-center">
      <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/10 text-xl text-amber-600 dark:text-amber-300">
        ⏸
      </div>
      <h1 className="text-xl font-bold tracking-tight text-[#0d2118] dark:text-white">{title}</h1>
      <p className="muted mt-2 text-sm leading-relaxed">{message}</p>
      {backHref && (
        <div className="mt-5">
          <Link href={backHref} className="btn-sec btn-sm">
            {backLabel ?? "Назад"}
          </Link>
        </div>
      )}
    </div>
  );
}
