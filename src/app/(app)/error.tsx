"use client";

export default function Error({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="card mx-auto mt-10 max-w-md text-center">
      <h2 className="text-lg font-semibold">Что-то пошло не так</h2>
      <p className="muted mt-1 text-sm">{error.digest ? "Код ошибки: " + error.digest : "Попробуйте ещё раз."}</p>
      <button className="btn mt-4" onClick={reset}>Повторить</button>
    </div>
  );
}
