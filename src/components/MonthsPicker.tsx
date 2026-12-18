"use client";
import { useId, useState } from "react";

/** Быстрые варианты срока рассрочки (месяцы). */
export const TERM_PRESETS = [4, 6, 12, 24] as const;
export const TERM_MIN = 1;
export const TERM_MAX = 60;

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

type Props = {
  /** Имя поля формы (скрытый input с итоговым числом месяцев). */
  name?: string;
  /** Управляемый режим: текущее значение. */
  value?: number;
  /** Неуправляемый режим: начальное значение. */
  defaultValue?: number;
  onChange?: (n: number) => void;
  label?: string;
  min?: number;
  max?: number;
  className?: string;
};

/**
 * Выбор срока рассрочки: кнопки 4 / 6 / 12 / 24 мес. + поле для ручного ввода любого срока (1–60 мес.).
 * Работает и в управляемых формах (value + onChange), и в формах на Server Actions (name + defaultValue).
 */
export function MonthsPicker({ name, value, defaultValue = 6, onChange, label, min = TERM_MIN, max = TERM_MAX, className }: Props) {
  const id = useId();
  const controlled = value !== undefined;
  const [inner, setInner] = useState(() => clamp(Math.round(defaultValue) || min, min, max));
  const current = controlled ? value : inner;
  // Текст в поле ручного ввода; null — показывать текущее значение
  const [draft, setDraft] = useState<string | null>(null);
  const isPreset = (TERM_PRESETS as readonly number[]).includes(current);
  const inputText = draft ?? (isPreset ? "" : String(current));

  const commit = (n: number) => {
    const v = clamp(n, min, max);
    if (!controlled) setInner(v);
    if (v !== current) onChange?.(v);
  };

  const pickPreset = (n: number) => {
    setDraft(null);
    commit(n);
  };

  const onInput = (raw: string) => {
    const digits = raw.replace(/\D/g, "").slice(0, 3);
    setDraft(digits);
    if (digits === "") return;
    const n = parseInt(digits, 10);
    if (Number.isFinite(n) && n >= min && n <= max) commit(n);
  };

  const onBlur = () => {
    if (draft === null) return;
    const n = parseInt(draft, 10);
    if (Number.isFinite(n)) commit(n);
    setDraft(null);
  };

  return (
    <div className={"min-w-0 " + (className ?? "")}>
      {label && <label htmlFor={id} className="label">{label}</label>}
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <div role="group" aria-label="Срок, месяцев" className="flex min-w-0 flex-wrap gap-1.5">
          {TERM_PRESETS.map((n) => {
            const active = current === n && draft !== "";
            return (
              <button
                key={n}
                type="button"
                onClick={() => pickPreset(n)}
                aria-pressed={active}
                className={
                  "inline-flex h-10 min-w-[2.75rem] items-center justify-center rounded-full border px-3 text-sm font-semibold tabular-nums transition-all duration-200 active:scale-95 " +
                  (active
                    ? "border-transparent text-white shadow-[0_6px_16px_rgba(25,185,101,0.28)]"
                    : "border-[#0f2d1e]/[0.08] bg-white/90 text-[#1b3a2b] hover:border-emerald-400/50 hover:bg-emerald-50/70 dark:border-emerald-400/15 dark:bg-[#14231d] dark:text-emerald-100 dark:hover:bg-[#1b3027]")
                }
                style={active ? { background: "linear-gradient(95deg, #21a038 0%, #19b965 55%, #12b5a6 100%)" } : undefined}
              >
                {n}
              </button>
            );
          })}
        </div>
        <div className="relative min-w-0">
          <input
            id={id}
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            autoComplete="off"
            value={inputText}
            onChange={(e) => onInput(e.target.value)}
            onBlur={onBlur}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
            placeholder="Свой срок"
            aria-label="Свой срок, месяцев"
            title={"От " + min + " до " + max + " мес."}
            className={
              "input h-10 w-[6.75rem] max-w-full rounded-full px-3.5 py-0 text-center text-sm font-semibold tabular-nums " +
              (!isPreset && draft !== "" ? "border-brand-500 ring-4 ring-brand-500/15" : "")
            }
          />
        </div>
        <span className="muted shrink-0 text-xs">мес.</span>
      </div>
      {name && <input type="hidden" name={name} value={current} />}
    </div>
  );
}
