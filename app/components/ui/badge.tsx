import type { ReactNode } from "react";
import { cn } from "./cn";

export type Tone = "brand" | "green" | "amber" | "red" | "slate" | "sky";

const badgeTones: Record<Tone, string> = {
  brand: "bg-brand-50 text-brand-700 ring-brand-200",
  green: "bg-success-50 text-success-700 ring-success-200",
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
        "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset",
        badgeTones[tone],
        className,
      )}
    >
      {dot ? <span className="h-1.5 w-1.5 rounded-full bg-current" /> : null}
      {children}
    </span>
  );
}
