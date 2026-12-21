import { useEffect, useRef, useState } from "react";
import { toPersianDigits } from "~/shared/persian";

/**
 * Counts up to the given value with an ease-out curve.
 *
 * The first render starts from zero so a freshly loaded dashboard feels alive;
 * later changes (live attendance updates) animate from the previous number.
 * Reduced-motion users jump straight to the final value.
 */
export function AnimatedNumber({
  value,
  duration = 900,
}: {
  value: number;
  duration?: number;
}) {
  const [display, setDisplay] = useState(0);
  const shown = useRef(0);
  const frame = useRef(0);

  useEffect(() => {
    const to = Math.max(0, Number.isFinite(value) ? value : 0);
    // Resume from what is actually on screen so a value change mid-animation
    // continues smoothly instead of jumping to the previous target first.
    const from = shown.current;

    const finish = () => {
      shown.current = to;
      setDisplay(to);
    };

    if (from === to) {
      finish();
      return;
    }

    const reduceMotion =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion || !Number.isFinite(duration) || duration <= 0) {
      finish();
      return;
    }

    const start = performance.now();
    cancelAnimationFrame(frame.current);
    const tick = (now: number) => {
      const progress = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      const next = Math.round(from + (to - from) * eased);
      shown.current = next;
      setDisplay(next);
      if (progress < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [value, duration]);

  return <>{toPersianDigits(display)}</>;
}
