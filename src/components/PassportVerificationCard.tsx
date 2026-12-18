"use client";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

type SideSlug = "main" | "registration";
type Status = "NONE" | "PENDING" | "VERIFIED" | "REJECTED";

const SIDES: { slug: SideSlug; title: string; hint: string }[] = [
  { slug: "main", title: "Главная страница", hint: "Данные и фото" },
  { slug: "registration", title: "Страница с пропиской", hint: "Регистрация" },
];

const STATUS_BADGE: Record<Status, { label: string; cls: string }> = {
  NONE: { label: "Нужны 2 фото паспорта", cls: "bg-[#edf4f0] text-[#355245] dark:bg-emerald-950/70 dark:text-emerald-200/80" },
  PENDING: { label: "На проверке", cls: "bg-amber-100 text-amber-800 dark:bg-amber-900/45 dark:text-amber-300" },
  VERIFIED: { label: "Верифицирован ✓", cls: "bg-[#dcfce7] text-[#116b35] dark:bg-emerald-900/50 dark:text-emerald-300" },
  REJECTED: { label: "Отклонён", cls: "bg-rose-100 text-rose-800 dark:bg-rose-900/45 dark:text-rose-300" },
};

/** Сжимает фото с телефона: не больше 1600 px по большей стороне, JPEG 0.82. */
async function compressImage(file: File, maxDim = 1600, quality = 0.82): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("Не удалось открыть изображение. Выберите фото в формате JPEG или PNG."));
      i.src = url;
    });
    let w = img.naturalWidth || img.width;
    let h = img.naturalHeight || img.height;
    if (!w || !h) throw new Error("Неверный формат изображения");
    if (w > maxDim || h > maxDim) {
      if (w >= h) {
        h = Math.round((h * maxDim) / w);
        w = maxDim;
      } else {
        w = Math.round((w * maxDim) / h);
        h = maxDim;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Не удалось обработать фото");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (!blob) throw new Error("Не удалось обработать фото");
    return blob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function PassportVerificationCard({
  personId,
  status: initialStatus,
  note,
  uploaded: initialUploaded,
}: {
  personId: string;
  status: Status;
  note: string | null;
  uploaded: { main: boolean; registration: boolean };
}) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>(initialStatus);
  const [uploaded, setUploaded] = useState(initialUploaded);
  const [busy, setBusy] = useState<SideSlug | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const inputs = { main: useRef<HTMLInputElement>(null), registration: useRef<HTMLInputElement>(null) };

  const count = (uploaded.main ? 1 : 0) + (uploaded.registration ? 1 : 0);
  const badge = STATUS_BADGE[status];

  function applyResult(d: { verificationStatus?: string; uploaded?: { main: boolean; registration: boolean } }) {
    if (d.verificationStatus === "NONE" || d.verificationStatus === "PENDING" || d.verificationStatus === "VERIFIED" || d.verificationStatus === "REJECTED") {
      setStatus(d.verificationStatus);
    }
    if (d.uploaded) setUploaded(d.uploaded);
    setVersion((v) => v + 1);
    router.refresh();
  }

  async function onPick(side: SideSlug, e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setError(null);
    setBusy(side);
    try {
      const blob = await compressImage(file);
      const fd = new FormData();
      fd.set("side", side);
      fd.set("file", blob, "passport-" + side + ".jpg");
      const r = await fetch("/api/p2p/passport", { method: "POST", body: fd, credentials: "same-origin" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Не удалось загрузить фото");
      applyResult(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки фото");
    } finally {
      setBusy(null);
    }
  }

  async function onDelete(side: SideSlug) {
    setError(null);
    setBusy(side);
    try {
      const r = await fetch("/api/p2p/passport?side=" + side, { method: "DELETE", credentials: "same-origin" });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || "Не удалось удалить фото");
      applyResult(d);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка удаления фото");
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="card space-y-4 rounded-[24px]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-[#0d2118] dark:text-white">Верификация по паспорту</h2>
          <p className="muted mt-0.5 text-xs leading-relaxed">
            Для верификации загрузите паспорт с двух сторон: главную страницу с данными и фото и страницу с пропиской.
          </p>
        </div>
        <span className={"inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold " + badge.cls}>
          {badge.label}
        </span>
      </div>

      {status === "REJECTED" && (
        <div className="rounded-2xl bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
          Проверка не пройдена{note ? ": " + note : ""}. Загрузите фото заново — заявка снова уйдёт на проверку.
        </div>
      )}
      {status === "PENDING" && (
        <div className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
          Оба фото загружены и отправлены на проверку.
        </div>
      )}
      {status === "VERIFIED" && (
        <div className="rounded-2xl bg-emerald-50 px-3.5 py-2.5 text-xs text-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200">
          Паспорт проверен. Если заменить фото, верификация снова уйдёт на проверку.
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {SIDES.map((s) => {
          const has = uploaded[s.slug];
          const loading = busy === s.slug;
          return (
            <div
              key={s.slug}
              className="flex min-w-0 flex-col gap-2.5 rounded-[20px] border border-[#0f2d1e]/10 bg-[#f4faf6] p-3 dark:border-emerald-400/10 dark:bg-[#0f1c16]"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-[#0d2118] dark:text-white">{s.title}</div>
                  <div className="muted text-[11px]">{s.hint}</div>
                </div>
                {has && <span className="shrink-0 text-xs font-semibold text-[#138a40] dark:text-emerald-300">✓ Загружено</span>}
              </div>

              {has ? (
                <a
                  href={"/api/p2p/passport/" + personId + "/" + s.slug + "?v=" + version}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-2xl bg-white dark:bg-black/20"
                >
                  <img
                    src={"/api/p2p/passport/" + personId + "/" + s.slug + "?v=" + version}
                    alt={"Паспорт: " + s.title.toLowerCase()}
                    className="h-36 w-full object-contain sm:h-40"
                  />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => inputs[s.slug].current?.click()}
                  disabled={loading}
                  className="flex h-36 w-full flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-[#19b965]/40 bg-white text-[#138a40] transition hover:bg-emerald-50 disabled:opacity-60 sm:h-40 dark:bg-black/20 dark:text-emerald-300"
                >
                  <span className="text-2xl">📷</span>
                  <span className="text-xs font-semibold">{loading ? "Загружаем..." : "Сфотографировать или выбрать"}</span>
                </button>
              )}

              <input
                ref={inputs[s.slug]}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/*"
                className="hidden"
                onChange={(e) => onPick(s.slug, e)}
              />

              {has && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => inputs[s.slug].current?.click()}
                    disabled={loading}
                    className="btn-sec btn-sm flex-1"
                  >
                    {loading ? "Подождите..." : "Заменить"}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(s.slug)}
                    disabled={loading}
                    className="btn-sec btn-sm"
                  >
                    Удалить
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="muted text-[11px]">
        Загружено фото: {count} из 2 · фото автоматически сжимаются перед отправкой. Их видят только вы, администратор и компании,
        которые рассматривают вашу заявку.
      </div>
      {error && (
        <div className="rounded-2xl bg-rose-100/80 px-3.5 py-2.5 text-xs font-semibold text-rose-800 dark:bg-rose-950/60 dark:text-rose-200">
          {error}
        </div>
      )}
    </section>
  );
}
