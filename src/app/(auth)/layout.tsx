import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";
import { getFeatureFlags } from "@/lib/featureFlags";
import { MaintenanceScreen } from "@/components/MaintenanceScreen";

export const dynamic = "force-dynamic";

export default async function AuthLayout({ children }: { children: React.ReactNode }) {
  const flags = await getFeatureFlags();
  if (flags.maintenanceMode) {
    return <MaintenanceScreen message={flags.maintenanceMessage} />;
  }
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div
        className="pointer-events-none absolute -top-36 left-1/2 h-[26rem] w-[48rem] -translate-x-1/2 rounded-full opacity-65 blur-3xl dark:opacity-25"
        style={{ background: "radial-gradient(circle, rgba(25,185,101,0.34) 0%, rgba(18,181,166,0.18) 55%, transparent 72%)" }}
      />
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <Link href="/" className="sber-pill page-enter mb-6 flex items-center gap-2.5 px-4 py-2 pr-5 font-bold tracking-tight text-[#0d2118] transition hover:-translate-y-0.5 dark:text-white">
        <img src="/icon.svg" alt="" className="h-8 w-8 rounded-xl" />
        <span className="text-base">ГораСчёт</span>
      </Link>
      <div className="page-enter relative w-full max-w-md">{children}</div>
    </div>
  );
}
