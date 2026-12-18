"use client";
import { useState } from "react";
import {
  ANNOUNCEMENT_AUDIENCES,
  ANNOUNCEMENT_AUDIENCE_LABEL,
  ANNOUNCEMENT_LEVELS,
  ANNOUNCEMENT_LEVEL_LABEL,
  isExternalLink,
  sanitizeAnnouncementLink,
  type AnnouncementAudience,
  type AnnouncementLevel,
} from "@/lib/announcementsPure";
import { AnnouncementBannerView, BANNER_STYLE } from "./AnnouncementBannerView";
import { SubmitButton } from "./SubmitButton";

export type AnnouncementFormValues = {
  id: string;
  title: string;
  body: string;
  level: AnnouncementLevel;
  audience: AnnouncementAudience;
  linkUrl: string;
  linkLabel: string;
  startsAt: string;
  endsAt: string;
  dismissible: boolean;
  active: boolean;
};

const LEVEL_DOT: Record<AnnouncementLevel, string> = {
  INFO: "bg-sky-500",
  SUCCESS: "bg-emerald-500",
  WARNING: "bg-amber-500",
  DANGER: "bg-rose-600",
};

/** Форма создания / редактирования системного объявления с живым предпросмотром баннера. */
export function AnnouncementEditor({
  action,
  initial,
  cancelHref,
}: {
  action: (fd: FormData) => void | Promise<void>;
  initial: AnnouncementFormValues;
  cancelHref?: string;
}) {
  const [v, setV] = useState<AnnouncementFormValues>(initial);
  const set = <K extends keyof AnnouncementFormValues>(k: K, val: AnnouncementFormValues[K]) =>
    setV((prev) => ({ ...prev, [k]: val }));

  const linkRaw = v.linkUrl.trim();
  const safeLink = sanitizeAnnouncementLink(linkRaw);
  const linkInvalid = linkRaw.length > 0 && !safeLink;
  const editing = Boolean(initial.id);

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
      <form action={action} className="space-y-4">
        {editing && <input type="hidden" name="id" value={initial.id} />}

        <label className="block">
          <span className="label">Заголовок</span>
          <input
            name="title"
            className="input"
            required
            maxLength={150}
            value={v.title}
            onChange={(e) => set("title", e.target.value)}
            placeholder="Например: Обновление ГораСчёт"
          />
        </label>

        <label className="block">
          <span className="label">Текст сообщения</span>
          <textarea
            name="body"
            className="input min-h-24"
            required
            maxLength={2000}
            rows={4}
            value={v.body}
            onChange={(e) => set("body", e.target.value)}
            placeholder="Текст, который увидят пользователи в баннере"
          />
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          <fieldset>
            <legend className="label">Уровень важности</legend>
            <div className="flex flex-wrap gap-2">
              {ANNOUNCEMENT_LEVELS.map((l) => (
                <label
                  key={l}
                  className={
                    "flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition " +
                    (v.level === l
                      ? "border-[#148f47] bg-[#e7f5ec] text-[#116b35] dark:bg-emerald-500/20 dark:text-emerald-200"
                      : "border-[#0f2d1e]/10 bg-white text-[#274436] hover:bg-[#f4faf6] dark:border-emerald-400/15 dark:bg-[#0f1c16] dark:text-emerald-100")
                  }
                >
                  <input
                    type="radio"
                    name="level"
                    value={l}
                    className="sr-only"
                    checked={v.level === l}
                    onChange={() => set("level", l)}
                  />
                  <span className={"h-2.5 w-2.5 rounded-full " + LEVEL_DOT[l]} aria-hidden />
                  {ANNOUNCEMENT_LEVEL_LABEL[l]}
                </label>
              ))}
            </div>
          </fieldset>

          <label className="block">
            <span className="label">Аудитория</span>
            <select
              name="audience"
              className="input"
              value={v.audience}
              onChange={(e) => set("audience", e.target.value as AnnouncementAudience)}
            >
              {ANNOUNCEMENT_AUDIENCES.map((a) => (
                <option key={a} value={a}>
                  {ANNOUNCEMENT_AUDIENCE_LABEL[a]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Текст кнопки-ссылки (необязательно)</span>
            <input
              name="linkLabel"
              className="input"
              maxLength={60}
              value={v.linkLabel}
              onChange={(e) => set("linkLabel", e.target.value)}
              placeholder="Подробнее"
            />
          </label>
          <label className="block">
            <span className="label">Ссылка кнопки (необязательно)</span>
            <input
              name="linkUrl"
              className="input"
              maxLength={500}
              value={v.linkUrl}
              onChange={(e) => set("linkUrl", e.target.value)}
              placeholder="/settings или https://…"
            />
            {linkInvalid && (
              <span className="mt-1 block text-xs font-medium text-rose-600">
                Допустимы только внутренние пути вида «/…» или ссылки http:// и https://
              </span>
            )}
          </label>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block">
            <span className="label">Показать с (необязательно, МСК)</span>
            <input
              type="datetime-local"
              name="startsAt"
              className="input"
              value={v.startsAt}
              onChange={(e) => set("startsAt", e.target.value)}
            />
          </label>
          <label className="block">
            <span className="label">Скрыть после (необязательно, МСК)</span>
            <input
              type="datetime-local"
              name="endsAt"
              className="input"
              value={v.endsAt}
              onChange={(e) => set("endsAt", e.target.value)}
            />
          </label>
        </div>

        <div className="flex flex-wrap gap-5">
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="dismissible"
              className="h-4 w-4 accent-emerald-600"
              checked={v.dismissible}
              onChange={(e) => set("dismissible", e.target.checked)}
            />
            Можно закрыть крестиком
          </label>
          <label className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="active"
              className="h-4 w-4 accent-emerald-600"
              checked={v.active}
              onChange={(e) => set("active", e.target.checked)}
            />
            Активно
          </label>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SubmitButton className="btn">{editing ? "Сохранить изменения" : "Создать объявление"}</SubmitButton>
          {cancelHref && (
            <a href={cancelHref} className="btn-sec">
              Отмена
            </a>
          )}
        </div>
      </form>

      <div className="lg:sticky lg:top-4 lg:self-start">
        <div className="label mb-2">Предпросмотр</div>
        <AnnouncementBannerView
          level={v.level}
          title={v.title || "Заголовок объявления"}
          body={v.body || "Здесь будет текст сообщения."}
          onClose={v.dismissible ? () => {} : undefined}
          action={
            safeLink ? (
              <span
                className={
                  "inline-flex items-center rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm " +
                  BANNER_STYLE[v.level].button
                }
              >
                {v.linkLabel.trim() || "Подробнее"} {isExternalLink(safeLink) ? "↗" : "→"}
              </span>
            ) : undefined
          }
        />
        <div className="muted mt-2 text-xs">
          Аудитория: {ANNOUNCEMENT_AUDIENCE_LABEL[v.audience]}
          {!v.active && " · объявление выключено и не будет показано"}
        </div>
      </div>
    </div>
  );
}
