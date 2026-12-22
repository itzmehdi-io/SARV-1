import type { ReactNode } from "react";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./cn";

export interface ProgressProps {
  value: number;
  max?: number;
  label?: ReactNode;
  showValue?: boolean;
  size?: "sm" | "md";
  ariaLabel?: string;
  className?: string;
  trackClassName?: string;
  fillClassName?: string;
}

/** پیشرفت (adapted from vibefarsi.ir/components/progress). Fills from the inline-start; the percent uses Persian digits. */
export function Progress({
  value,
  max = 100,
  label,
  showValue = false,
  size = "md",
  ariaLabel,
  className,
  trackClassName,
  fillClassName,
}: ProgressProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div className={cn("space-y-1.5", className)}>
      {label || showValue ? (
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>{label}</span>
          {showValue ? (
            <span className="text-ink-500 tabular">
              {toPersianDigits(Math.round(pct))}٪
            </span>
          ) : null}
        </div>
      ) : null}
      <div
        role="progressbar"
        aria-label={ariaLabel}
        aria-valuenow={Math.round(value)}
        aria-valuemin={0}
        aria-valuemax={max}
        className={cn(
          "w-full overflow-hidden rounded-full bg-ink-200",
          size === "sm" ? "h-1.5" : "h-2",
          trackClassName,
        )}
      >
        <div
          className={cn(
            "h-full rounded-full bg-brand-700 transition-[width] duration-300 motion-reduce:transition-none",
            fillClassName,
          )}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
