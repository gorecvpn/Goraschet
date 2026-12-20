"use client";

import { useState } from "react";
import type { ClientMessageTemplateId, ClientMessageTemplateItem } from "@/lib/clientMessageTemplates";
import { buildTelegramPhoneUrl, buildWhatsAppUrl } from "@/lib/remindersPure";

export function ContractMessageTemplates({
  templates,
  clientPhone,
  defaultId = "payment_reminder",
}: {
  templates: ClientMessageTemplateItem[];
  clientPhone: string;
  defaultId?: ClientMessageTemplateId;
}) {
  const initial = templates.find((t) => t.id === defaultId) ?? templates[0];
  const [activeId, setActiveId] = useState<ClientMessageTemplateId>(initial.id);
  const [drafts, setDrafts] = useState<Record<string, string>>(() =>
    Object.fromEntries(templates.map((t) => [t.id, t.text])),
  );
  const [copied, setCopied] = useState(false);

  const current = templates.find((t) => t.id === activeId) ?? templates[0];
  const text = drafts[current.id] ?? current.text;
  const hasPhone = Boolean(clientPhone.replace(/\D/g, ""));
  const waHref = hasPhone ? buildWhatsAppUrl(clientPhone, text) : "";
  const tgHref = hasPhone ? buildTelegramPhoneUrl(clientPhone, text) : "";

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback for restricted WebViews
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      } finally {
        document.body.removeChild(ta);
      }
    }
  }

  return (
    <section className="card space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold">Шаблоны сообщений клиенту</h3>
          <p className="muted text-xs">{current.description}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Шаблоны сообщений">
        {templates.map((tpl) => {
          const isActive = tpl.id === current.id;
          return (
            <button
              key={tpl.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => {
                setActiveId(tpl.id);
                setCopied(false);
              }}
              className={
                "cursor-pointer rounded-full px-3 py-1.5 text-xs font-medium transition touch-manipulation " +
                (isActive
                  ? "bg-[#148f47] text-white shadow-sm"
                  : "border border-[#0f2d1e]/10 bg-white text-slate-700 hover:bg-[#f4fbf7] dark:border-emerald-400/20 dark:bg-emerald-950/30 dark:text-emerald-100")
              }
            >
              {tpl.shortLabel}
            </button>
          );
        })}
      </div>

      <textarea
        value={text}
        onChange={(e) => setDrafts((prev) => ({ ...prev, [current.id]: e.target.value }))}
        rows={5}
        className="input w-full text-xs leading-relaxed"
        aria-label="Текст сообщения клиенту"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={handleCopy}
          className="btn-sec btn-sm"
        >
          {copied ? "Скопировано ✓" : "Скопировать текст"}
        </button>

        {hasPhone && (
          <>
            <a
              href={waHref}
              target="_blank"
              rel="noreferrer"
              className="btn btn-sm"
            >
              WhatsApp
            </a>
            <a
              href={tgHref}
              target="_blank"
              rel="noreferrer"
              onClick={() => {
                void handleCopy();
              }}
              className="btn-sec btn-sm"
              title="Текст скопируется в буфер, затем откроется Telegram"
            >
              Telegram
            </a>
          </>
        )}
      </div>
    </section>
  );
}
