"use client";
import { useEffect, useRef, useState } from "react";
import { countUpValueAt, formatCountUp, type CountUpFormat } from "@/lib/dashboard/dashboardMotion";

interface CountUpProps {
  /** The exact final figure. The animation always lands on this value. */
  value: number;
  format?: CountUpFormat;
  /** Animation length in ms (default 900 — one reference-reel beat). */
  duration?: number;
  className?: string;
  /** Accessible label for the figure; defaults to the formatted value. */
  ariaLabel?: string;
}

/**
 * CountUp — animated dashboard figure (the payoff: a number ticking live).
 *
 * - First paint renders the EXACT final figure, so the number is correct
 *   even before/without JS animation; the count-up then runs in an effect
 *   from 0 (or from the previous value on change) and lands exactly on
 *   `value` (countUpValueAt clamps the last frame to `to`).
 * - `prefers-reduced-motion` renders the final figure with no animation.
 * - Pure formatting/easing live in lib/dashboard/dashboardMotion.ts and are
 *   unit-tested; this component is only the rAF driver.
 */
export default function CountUp({ value, format = "int", duration = 900, className, ariaLabel }: CountUpProps) {
  const target = Number(value) || 0;
  const [display, setDisplay] = useState<number>(target);
  const previousRef = useRef<number>(target);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const from = previousRef.current;
    if (from === target) {
      setDisplay(target);
      return;
    }
    if (typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setDisplay(target);
      previousRef.current = target;
      return;
    }
    const start = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / Math.max(1, duration));
      const next = countUpValueAt(from, target, progress);
      setDisplay(next);
      if (progress < 1) {
        rafRef.current = requestAnimationFrame(tick);
      } else {
        previousRef.current = target;
      }
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      previousRef.current = target;
    };
  }, [target, duration]);

  // Figures never wrap mid-number; currency also gets .ep-money so
  // "Rs 5,000" stays on one line in KPI cards and ledger rows alike.
  const mergedClassName = [className, "dash-count-up", format === "currency" ? "ep-money" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={mergedClassName} aria-label={ariaLabel || formatCountUp(target, format)}>
      {formatCountUp(display, format)}
    </span>
  );
}
