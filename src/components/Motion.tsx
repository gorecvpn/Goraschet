"use client";
import { useEffect, useRef, useState } from "react";
import { formatRub } from "@/lib/money";

/** Плавная анимация денежной суммы (копейки -> рубли) при изменении расчёта. */
export function AnimatedRub({ value, className = "" }: { value: number; className?: string }) {
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    const start = fromRef.current;
    const diff = value - start;
    if (diff === 0) return;
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    const duration = 320;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = Math.round(start + diff * eased);
      setDisplay(cur);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      } else {
        fromRef.current = value;
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return <span className={"tabular-nums " + className}>{formatRub(display)}</span>;
}
