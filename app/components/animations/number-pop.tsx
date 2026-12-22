import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "~/components/ui/cn";

const numberFormatter = new Intl.NumberFormat("en-US", {
  maximumFractionDigits: 0,
});

/** Persian grouped number without the unit, matching `formatToman`. */
export function faNumber(value: number): string {
  if (!Number.isFinite(value)) return "—";
  return toPersianDigits(numberFormatter.format(value));
}

/**
 * ظهور رقم‌ها. Whenever `value` changes, each digit re-enters with a blurred
 * pop. The stagger starts from the ones digit — the right edge of a Persian
 * number — so a price reads as settling from its end. Requires the
 * `digit-pop` keyframes.
 */
export function NumberPop({
  value,
  format = faNumber,
  unit,
  stagger = 30,
  from = "bottom",
  className,
  unitClassName,
}: {
  value: number;
  format?: (n: number) => string;
  unit?: ReactNode;
  /** Milliseconds between neighbouring digits. */
  stagger?: number;
  from?: "bottom" | "top";
  className?: string;
  unitClassName?: string;
}) {
  const text = format(value);
  const chars = Array.from(text);
  const last = chars.length - 1;
  const unitText = typeof unit === "string" ? ` ${unit}` : "";
  // Do not animate dozens of table cells on first paint; only animate when a
  // live value actually changes after mount.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
  }, []);
  const animate = mounted.current;

  return (
    <span
      className={cn(
        "inline-flex items-baseline gap-0.5 whitespace-nowrap tabular-nums",
        className,
      )}
      aria-live="polite"
    >
      {/* dir=ltr keeps the most-significant digit on the left inside an RTL line; the key remounts the digits on every change. */}
      <span
        key={animate ? text : undefined}
        dir="ltr"
        aria-hidden="true"
        className="inline-flex items-baseline tracking-tight"
        style={{ "--pop-y": from === "bottom" ? 1 : -1 } as CSSProperties}
      >
        {chars.map((ch, index) => (
          <span
            key={index}
            data-anim={animate ? "digit-pop" : undefined}
            className="inline-block -mx-[0.015em]"
            style={
              animate
                ? {
                    animation:
                      "digit-pop 0.32s cubic-bezier(0.34,1.45,0.64,1) both",
                    animationDelay: `${(last - index) * Math.min(stagger, 20)}ms`,
                  }
                : undefined
            }
          >
            {ch}
          </span>
        ))}
      </span>
      {unit ? (
        <span
          aria-hidden="true"
          className={cn(
            "text-[0.68em] font-medium text-muted-foreground",
            unitClassName,
          )}
        >
          {unit}
        </span>
      ) : null}
      <span className="sr-only">
        {text}
        {unitText}
      </span>
    </span>
  );
}
