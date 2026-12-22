"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { cn } from "~/components/ui/cn";

/**
 * تعویض متن. Swaps a status label in place: the old text lifts out through a
 * small blur while the new one rises in from the other side, both at once.
 * Pass `options` so the slot is as wide as the longest label and the button
 * around it never jumps. Requires the `swap-in` and `swap-out` keyframes.
 */
export function TextSwap({
  value,
  options,
  duration = 150,
  direction = "up",
  align = "center",
  className,
}: {
  value: string;
  /** Every label this slot can show; reserves width. */
  options?: string[];
  duration?: number;
  direction?: "up" | "down";
  align?: "center" | "start";
  className?: string;
}) {
  // Remember the previous value during render so the outgoing copy can animate out.
  const [prev, setPrev] = useState(value);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (value !== prev) {
    setPrev(value);
    setLeaving(prev);
  }
  useEffect(() => {
    if (leaving === null) return;
    const id = window.setTimeout(() => setLeaving(null), duration);
    return () => window.clearTimeout(id);
  }, [leaving, duration]);

  const longest =
    options?.reduce((a, b) => (b.length > a.length ? b : a), "") ?? "";
  const cell = cn(
    "col-start-1 row-start-1 inline-block whitespace-nowrap",
    align === "center" ? "text-center" : "text-start",
  );

  return (
    <span
      className={cn("relative inline-grid", className)}
      aria-live="polite"
      style={{ "--swap-y": direction === "up" ? "4px" : "-4px" } as CSSProperties}
    >
      {longest ? (
        <span
          aria-hidden="true"
          className={cn(cell, "invisible")}
        >
          {longest}
        </span>
      ) : null}
      {leaving !== null ? (
        <span
          aria-hidden="true"
          data-anim="swap-out"
          className={cn(cell, "text-swap-leaving")}
          style={{ animation: `swap-out ${duration}ms ease-in-out both` }}
        >
          {leaving}
        </span>
      ) : null}
      <span
        key={value}
        data-anim={leaving !== null ? "swap-in" : undefined}
        className={cell}
        style={
          leaving !== null
            ? { animation: `swap-in ${duration}ms ease-in-out both` }
            : undefined
        }
      >
        {value}
      </span>
    </span>
  );
}
