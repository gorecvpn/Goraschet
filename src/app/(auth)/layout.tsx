import Link from "next/link";
import { ThemeToggle } from "@/components/ThemeToggle";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-96 w-[48rem] -translate-x-1/2 rounded-full bg-brand-300/30 blur-3xl dark:bg-brand-700/20" />
      <div className="absolute right-4 top-4"><ThemeToggle /></div>
      <Link href="/" className="page-enter mb-6 flex items-center gap-2 text-lg font-semibold text-brand-800 dark:text-brand-300">
        <img src="/icon.svg" alt="" className="h-9 w-9" /> Горасчёт
      </Link>
      <div className="page-enter relative w-full max-w-md">{children}</div>
    </div>
  );
}
