"use client";
import { useState } from "react";
import { SubmitButton } from "./SubmitButton";

function resizeImageToDataUrl(file: File, maxDim = 1200, quality = 0.78): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Не удалось прочитать файл"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Неверный формат изображения"));
      img.onload = () => {
        let w = img.width;
        let h = img.height;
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
        if (!ctx) return reject(new Error("Canvas недоступен"));
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function SellerConfirmForm({
  confirmAction,
  declineAction,
}: {
  confirmAction: (fd: FormData) => Promise<void>;
  declineAction: (fd: FormData) => Promise<void>;
}) {
  const [photoData, setPhotoData] = useState("");
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  const [showDecline, setShowDecline] = useState(false);

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    setPhotoErr(null);
    const f = e.target.files?.[0];
    if (!f) {
      setPhotoData("");
      return;
    }
    try {
      const dataUrl = await resizeImageToDataUrl(f);
      if (dataUrl.length > 560000) {
        setPhotoErr("Фото слишком большое, выберите другое изображение");
        return;
      }
      setPhotoData(dataUrl);
    } catch (err) {
      setPhotoErr(err instanceof Error ? err.message : "Ошибка загрузки фото");
    }
  }

  return (
    <div className="space-y-4">
      <form action={confirmAction} className="space-y-4">
        <input type="hidden" name="sellerPhotoData" value={photoData} />
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Серийный номер / IMEI (если есть)</span>
            <input name="sellerSerialNumber" placeholder="Помогает компаниям быстрее одобрить" className="input" />
          </label>
          <label className="block">
            <span className="label">Фото товара (необязательно)</span>
            <input type="file" accept="image/*" onChange={onFile} className="input py-2 text-xs" />
          </label>
        </div>
        {photoErr && <div className="text-xs font-semibold text-rose-600">{photoErr}</div>}
        {photoData && (
          <div className="flex items-center gap-3">
            <img src={photoData} alt="Фото товара" className="h-20 w-20 rounded-2xl object-cover shadow-sm" />
            <button type="button" onClick={() => setPhotoData("")} className="btn-sec btn-sm">Удалить фото</button>
          </div>
        )}
        <label className="block">
          <span className="label">Комментарий продавца</span>
          <textarea name="sellerItemNotes" rows={2} placeholder="Подтверждаю наличие товара и цену..." className="input" />
        </label>
        <div className="flex flex-wrap gap-2">
          <SubmitButton className="btn flex-1 py-3 text-sm">Подтвердить товар и цену → на биржу</SubmitButton>
          <button type="button" onClick={() => setShowDecline((v) => !v)} className="btn-sec py-3 text-sm">
            Отклонить
          </button>
        </div>
      </form>

      {showDecline && (
        <form action={declineAction} className="space-y-3 rounded-2xl border border-rose-200 bg-rose-50/70 p-4 dark:border-rose-900/50 dark:bg-rose-950/30">
          <label className="block">
            <span className="label">Причина отклонения</span>
            <input name="reason" placeholder="Например, неверная цена или товар уже продан" className="input" />
          </label>
          <SubmitButton className="btn-danger btn-sm">Подтвердить отклонение сделки</SubmitButton>
        </form>
      )}
    </div>
  );
}
