"use client";
import { useEffect, useState } from "react";
import { dismissalKey, isExternalLink, normalizeLevel, sanitizeAnnouncementLink } from "@/lib/announcementsPure";
import { AnnouncementBannerView, BANNER_STYLE } from "./AnnouncementBannerView";

export type SystemBannerItem = {
  id: string;
  title: string;
  body: string;
  level: string;
  dismissible: boolean;
  linkUrl: string | null;
  linkLabel: string | null;
  updatedAt: string;
};

const STORAGE_PREFIX = "goraschet_banner_closed:";

/** Системные баннеры платформы ГораСчёт вверху кабинета компаний или кабинета /me. */
export function SystemBanners({ banners, className = "" }: { banners: SystemBannerItem[]; className?: string }) {
  const [closed, setClosed] = useState<Set<string>>(new Set());

  useEffect(() => {
    const next = new Set<string>();
    try {
      for (const b of banners) {
        const key = dismissalKey(b.id, b.updatedAt);
        if (localStorage.getItem(STORAGE_PREFIX + key)) next.add(key);
      }
    } catch {
      /* localStorage недоступен */
    }
    setClosed(next);
  }, [banners]);

  if (!banners.length) return null;

  const visible = banners.filter((b) => !(b.dismissible && closed.has(dismissalKey(b.id, b.updatedAt))));
  if (!visible.length) return null;

  const close = (b: SystemBannerItem) => {
    const key = dismissalKey(b.id, b.updatedAt);
    try {
      localStorage.setItem(STORAGE_PREFIX + key, "1");
    } catch {
      /* ignore */
    }
    setClosed((prev) => new Set(prev).add(key));
  };

  return (
    <div className={"no-print space-y-2 " + className} aria-live="polite">
      {visible.map((b) => {
        const level = normalizeLevel(b.level);
        const href = sanitizeAnnouncementLink(b.linkUrl);
        const external = href ? isExternalLink(href) : false;
        return (
          <AnnouncementBannerView
            key={dismissalKey(b.id, b.updatedAt)}
            level={level}
            title={b.title}
            body={b.body}
            onClose={b.dismissible ? () => close(b) : undefined}
            action={
              href ? (
                <a
                  href={href}
                  {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                  className={
                    "inline-flex items-center rounded-full px-3.5 py-1.5 text-xs font-semibold shadow-sm transition " +
                    BANNER_STYLE[level].button
                  }
                >
                  {b.linkLabel?.trim() || "Подробнее"} {external ? "↗" : "→"}
                </a>
              ) : undefined
            }
          />
        );
      })}
    </div>
  );
}
