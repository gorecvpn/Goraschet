"use client";
import { useRef, type ReactNode } from "react";

/** Модальное окно на нативном <dialog> с плавным появлением. */
export function Modal({ trigger, title, children, triggerClass = "btn" }: { trigger: ReactNode; title: string; children: ReactNode; triggerClass?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button type="button" className={triggerClass} onClick={() => ref.current?.showModal()}>{trigger}</button>
      <dialog ref={ref} className="modal" onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3 dark:border-slate-800">
          <h3 className="font-semibold">{title}</h3>
          <button type="button" aria-label="Закрыть" className="rounded-lg px-2 py-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800" onClick={() => ref.current?.close()}>✕</button>
        </div>
        <div className="max-h-[75vh] overflow-y-auto p-5">{children}</div>
      </dialog>
    </>
  );
}
