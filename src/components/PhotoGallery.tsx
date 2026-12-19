"use client";
import { useRef, useState } from "react";
import { Badge, Card } from "@/components/ui";
import {
  CLIENT_PHOTO_CATEGORIES,
  CONTRACT_PHOTO_CATEGORIES,
  categoryLabel,
  type PhotoMeta,
} from "@/lib/photos";

async function compressImageFile(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxDim = 1280;
    let { width, height } = bitmap;
    if (width > maxDim || height > maxDim) {
      if (width >= height) {
        height = Math.max(1, Math.round((height * maxDim) / width));
        width = maxDim;
      } else {
        width = Math.max(1, Math.round((width * maxDim) / height));
        height = maxDim;
      }
    }
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Браузер не поддерживает сжатие фото");
    ctx.drawImage(bitmap, 0, 0, width, height);

    let quality = 0.8;
    let dataUrl = canvas.toDataURL("image/jpeg", quality);
    while (dataUrl.length > 560_000 && quality > 0.35) {
      quality -= 0.12;
      dataUrl = canvas.toDataURL("image/jpeg", quality);
    }
    return dataUrl;
  } finally {
    bitmap.close();
  }
}

function formatKb(bytes: number): string {
  return Math.max(1, Math.round(bytes / 1024)) + " КБ";
}

export function PhotoGallery({
  kind,
  entityId,
  initialPhotos,
  canEdit,
}: {
  kind: "client" | "contract";
  entityId: string;
  initialPhotos: PhotoMeta[];
  canEdit: boolean;
}) {
  const categories = kind === "client" ? CLIENT_PHOTO_CATEGORIES : CONTRACT_PHOTO_CATEGORIES;
  const [photos, setPhotos] = useState<PhotoMeta[]>(initialPhotos);
  const [category, setCategory] = useState<string>(categories[0].id);
  const [label, setLabel] = useState("");
  const [uploading, setUploading] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<PhotoMeta | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const uploadEndpoint =
    kind === "client" ? `/api/clients/${entityId}/photos` : `/api/contracts/${entityId}/photos`;

  const onFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploading(true);
    try {
      const dataUrl = await compressImageFile(file);
      const res = await fetch(uploadEndpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          dataUrl,
          category,
          label: label.trim() || undefined,
        }),
      });
      const json = (await res.json()) as { photo?: PhotoMeta; error?: string };
      if (!res.ok || !json.photo) {
        setError(json.error ?? "Не удалось загрузить фото");
        return;
      }
      setPhotos((prev) => [json.photo!, ...prev]);
      setLabel("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ошибка при обработке фото");
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const deletePhoto = async (photo: PhotoMeta) => {
    if (!window.confirm("Удалить это фото?")) return;
    setDeletingId(photo.id);
    setError(null);
    try {
      const res = await fetch(photo.url, { method: "DELETE" });
      if (!res.ok) {
        const j = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(j?.error ?? "Не удалось удалить фото");
        return;
      }
      setPhotos((prev) => prev.filter((p) => p.id !== photo.id));
      if (preview?.id === photo.id) setPreview(null);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <Card
      title={kind === "client" ? "Фото паспорта и документов" : "Фото товара и договора"}
      actions={<Badge tone={photos.length > 0 ? "green" : "slate"}>{photos.length} фото</Badge>}
    >
      {canEdit && (
        <div className="mb-4 rounded-2xl border border-[#0f2d1e]/[0.07] bg-[#f7faf8] p-3.5 dark:border-emerald-400/10 dark:bg-[#0d1d16]/70">
          <div className="grid gap-2 sm:grid-cols-3">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="input"
              aria-label="Тип документа"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Подпись (необязательно)"
              maxLength={80}
              className="input"
            />
            <label className="btn flex cursor-pointer items-center justify-center gap-1.5 text-center text-sm">
              <span>{uploading ? "Сжатие и загрузка…" : "+ Загрузить фото"}</span>
              <input
                ref={inputRef}
                type="file"
                accept="image/*"
                disabled={uploading}
                onChange={onFileSelected}
                className="hidden"
              />
            </label>
          </div>
          <p className="muted mt-2 text-xs">
            Фото с телефона сжимается автоматически перед отправкой и надёжно хранится в базе.
          </p>
        </div>
      )}

      {error && (
        <div className="mb-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 dark:border-rose-500/30 dark:bg-rose-950/40 dark:text-rose-200">
          {error}
        </div>
      )}

      {photos.length === 0 ? (
        <p className="muted text-sm">
          {kind === "client"
            ? "Фотографии паспорта и документов пока не загружены."
            : "Фотографии товара, подписанного договора или чеков пока не загружены."}
        </p>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((p) => (
            <div
              key={p.id}
              className="group overflow-hidden rounded-2xl border border-[#0f2d1e]/[0.08] bg-white/80 dark:border-emerald-400/15 dark:bg-[#0d1d16]/80"
            >
              <button
                type="button"
                onClick={() => setPreview(p)}
                className="block aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-slate-900"
              >
                <img
                  src={p.url}
                  alt={p.label || categoryLabel(kind, p.category)}
                  loading="lazy"
                  className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                />
              </button>
              <div className="p-2.5">
                <div className="truncate text-xs font-semibold text-[#0d2118] dark:text-white">
                  {categoryLabel(kind, p.category)}
                </div>
                {p.label && <div className="muted truncate text-[11px]">{p.label}</div>}
                <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px]">
                  <span className="muted">{formatKb(p.sizeBytes)}</span>
                  {canEdit && (
                    <button
                      type="button"
                      disabled={deletingId === p.id}
                      onClick={() => deletePhoto(p)}
                      className="font-medium text-rose-600 hover:underline disabled:opacity-50 dark:text-rose-400"
                    >
                      {deletingId === p.id ? "Удаление…" : "Удалить"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {preview && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setPreview(null)}
          className="fixed inset-0 z-[140] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-3xl overflow-hidden rounded-[24px] bg-white shadow-2xl dark:bg-[#0e1f18]"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-4 py-3 dark:border-slate-800">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[#0d2118] dark:text-white">
                  {categoryLabel(kind, preview.category)}
                  {preview.label ? " · " + preview.label : ""}
                </div>
                <div className="muted text-xs">{formatKb(preview.sizeBytes)}</div>
              </div>
              <div className="flex items-center gap-2">
                <a href={preview.url} target="_blank" rel="noreferrer" className="btn-sec btn-sm">
                  Открыть
                </a>
                <button
                  type="button"
                  onClick={() => setPreview(null)}
                  className="rounded-xl px-2.5 py-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                >
                  ✕
                </button>
              </div>
            </div>
            <div className="flex max-h-[75vh] items-center justify-center overflow-auto bg-slate-950/90 p-2">
              <img
                src={preview.url}
                alt={preview.label || categoryLabel(kind, preview.category)}
                className="max-h-[72vh] w-auto rounded-lg object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
