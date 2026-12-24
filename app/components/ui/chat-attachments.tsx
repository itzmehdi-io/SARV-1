"use client";

import type { SupportTicketAttachment } from "~/shared/types";
import { formatFileSize } from "~/lib/format";
import { Icon } from "../icons";
import { cn } from "./cn";

/**
 * Downloadable attachment chips inside a chat bubble. Uploaded files are never
 * previewed inline; each entry is a compact file link with its name and size.
 */
export function ChatAttachmentLinks({
  attachments,
  tone = "default",
  className,
}: {
  attachments: SupportTicketAttachment[];
  tone?: "default" | "own";
  className?: string;
}) {
  if (attachments.length === 0) return null;
  return (
    <div
      dir="rtl"
      className={cn(
        // Stack chips vertically so a multi-file message does not inflate the
        // bubble to its max width (a wrapping row reports the sum of all chip
        // widths as its intrinsic max-content).
        "flex min-w-0 max-w-full flex-col items-start gap-1.5 whitespace-normal",
        className,
      )}
    >
      {attachments.map((attachment) => (
        <a
          key={attachment.id}
          href={`/support/attachments/${attachment.id}`}
          download={attachment.name}
          title={attachment.name}
          className={cn(
            "inline-flex min-w-0 max-w-full items-center gap-1.5 overflow-hidden rounded-lg border px-2 py-1 text-[0.6875rem] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600",
            tone === "own"
              ? "border-white/25 bg-white/10 text-white hover:bg-white/20"
              : "border-ink-200 bg-card text-ink-700 hover:border-brand-300 hover:bg-brand-50",
          )}
        >
          <Icon name="attachment" className="h-3.5 w-3.5 shrink-0" />
          <span
            dir="ltr"
            className="min-w-0 max-w-[7.5rem] truncate text-start"
          >
            {attachment.name}
          </span>
          <span
            className={cn(
              "shrink-0 text-[0.625rem] font-medium tabular",
              tone === "own" ? "text-white/75" : "text-ink-500",
            )}
          >
            {formatFileSize(attachment.size)}
          </span>
        </a>
      ))}
    </div>
  );
}
