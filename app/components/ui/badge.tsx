import type { ReactNode } from "react";
import { cn } from "./cn";

/**
 * The app's badge vocabulary: one tinted pill per semantic tone. Status is
 * never communicated by colour alone — callers pair a tone with a label, an
 * icon or `dot`.
 */
export type Tone = "brand" | "green" | "amber" | "red" | "slate" | "sky";

const TONES: Record<Tone, string> = {
  brand: "bg-brand-50 text-brand-700 ring-brand-200",
  green: "bg-cypress-50 text-cypress-700 ring-cypress-200",
  amber: "bg-warning-50 text-warning-700 ring-warning-200",
  red: "bg-danger-50 text-danger-700 ring-danger-200",
  slate: "bg-ink-100 text-ink-600 ring-ink-200",
  sky: "bg-info-50 text-info-700 ring-info-200",
};

export function Badge({
  tone = "slate",
  children,
  className,
  dot,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
  dot?: boolean;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.6875rem] font-semibold leading-5 ring-1 ring-inset",
        TONES[tone],
        className,
      )}
    >
      {dot ? (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-current"
        />
      ) : null}
      {children}
    </span>
  );
}
