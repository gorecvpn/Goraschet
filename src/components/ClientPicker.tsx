"use client";
import { useMemo, useState } from "react";
import { formatPhone } from "@/lib/normalize";
import { Avatar, SearchBox } from "./lists/ListKit";
import { filterClientsForPicker } from "@/lib/clientPickerSearch";

export { filterClientsForPicker };

export type ClientPickOption = { id: string; name: string; phone: string };

/**
 * Встроенный выбор клиента в стиле списка «Клиенты»: поиск + прокручиваемый
 * список строк, после выбора — компактная зелёная карточка с кнопкой «Изменить».
 */
export function ClientPicker({
  clients,
  value,
  onChange,
  name = "clientId",
}: {
  clients: ClientPickOption[];
  value: string;
  onChange: (id: string) => void;
  name?: string;
}) {
  const [q, setQ] = useState("");
  const [changing, setChanging] = useState(false);
  const selected = useMemo(() => clients.find((c) => c.id === value) ?? null, [clients, value]);
  const filtered = useMemo(() => filterClientsForPicker(clients, q), [clients, q]);
  const showSelected = !!selected && !changing;

  return (
    <div className="space-y-2">
      <span className="label">Клиент *</span>
      <input type="hidden" name={name} value={selected ? selected.id : ""} />

      {showSelected ? (
        <div className="flex items-center gap-3 rounded-2xl border border-emerald-300/70 bg-[#ecfdf3] px-3.5 py-3 dark:border-emerald-500/40 dark:bg-emerald-950/45">
          <Avatar name={selected.name} />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{selected.name}</span>
            <span className="muted mt-0.5 block truncate text-sm">{formatPhone(selected.phone) || selected.phone}</span>
          </span>
          <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-[#19b965] text-xs font-bold text-white">✓</span>
          <button
            type="button"
            onClick={() => { setChanging(true); setQ(""); }}
            className="btn-sec btn-sm shrink-0 rounded-full px-3"
          >
            Изменить
          </button>
        </div>
      ) : (
        <>
          <SearchBox value={q} onChange={setQ} placeholder="Поиск клиента по ФИО или телефону…" />
          <div className="max-h-64 overflow-y-auto overscroll-contain rounded-2xl border border-[#0f2d1e]/[0.06] bg-white shadow-[0_4px_16px_rgba(15,45,30,0.04)] dark:border-emerald-400/[0.10] dark:bg-[#121f1a]/95">
            {clients.length === 0 ? (
              <p className="muted px-4 py-6 text-center text-sm">Клиентов пока нет — добавьте клиента кнопкой «+ Новый клиент».</p>
            ) : filtered.length === 0 ? (
              <p className="muted px-4 py-6 text-center text-sm">Клиентов не найдено</p>
            ) : (
              <div role="listbox" aria-label="Клиенты" className="divide-y divide-[#0f2d1e]/[0.06] dark:divide-emerald-400/10">
                {filtered.map((c) => {
                  const active = c.id === value;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      onClick={() => { onChange(c.id); setChanging(false); setQ(""); }}
                      className={
                        "flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[#f4fbf7] active:bg-[#eef7f1] dark:hover:bg-emerald-950/30 dark:active:bg-emerald-950/50 " +
                        (active ? "bg-[#ecfdf3] dark:bg-emerald-950/45" : "")
                      }
                    >
                      <Avatar name={c.name} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-[#0d2118] dark:text-white">{c.name}</span>
                        <span className="muted mt-0.5 block truncate text-sm">{formatPhone(c.phone) || c.phone}</span>
                      </span>
                      {active && <span aria-hidden className="shrink-0 text-[#148f47] dark:text-emerald-300">✓</span>}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          {selected && changing && (
            <button type="button" onClick={() => setChanging(false)} className="text-sm font-medium text-[#148f47] hover:underline dark:text-emerald-400">
              Оставить: {selected.name}
            </button>
          )}
        </>
      )}
    </div>
  );
}
