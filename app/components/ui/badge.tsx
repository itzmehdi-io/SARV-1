import type { ReactNode } from "react";
import { Badge as DuiBadge, type BadgeTone } from "~/components/dui/badge";
import { cn } from "./cn";

/**
 * The app's badge vocabulary, mapped onto Devigner UI's tone set so every
 * badge in the product picks up the library's theme-aware colouring: its fill
 * and outline are derived from the text colour, and that colour flips with
 * `.dark` on its own. The public `Tone` union is unchanged, so no call site
 * had to be touched.
 */
export type Tone = "brand" | "green" | "amber" | "red" | "slate" | "sky";

const TONE_MAP: Record<Tone, { tone: BadgeTone; text: string }> = {
  // Devigner has no brand tone, so the teal comes from an explicit text colour
  // marked important to win over the neutral default.
  brand: { tone: "neutral", text: "text-brand-700! dark:text-brand-300!" },
  green: { tone: "success", text: "" },
  amber: { tone: "warning", text: "" },
  red: { tone: "danger", text: "" },
  slate: { tone: "neutral", text: "" },
  sky: { tone: "info", text: "" },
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
  const mapped = TONE_MAP[tone];
  return (
    <DuiBadge
      tone={mapped.tone}
      size="sm"
      icon={
        dot ? (
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 rounded-full bg-current"
          />
        ) : undefined
      }
      className={cn(mapped.text, className)}
    >
      {children}
    </DuiBadge>
  );
}
