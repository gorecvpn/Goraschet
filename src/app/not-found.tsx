import Link from "next/link";

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
      <div className="text-6xl font-semibold text-brand-700">404</div>
      <p className="muted">Страница не найдена</p>
      <Link href="/" className="btn">На главную</Link>
    </div>
  );
}
