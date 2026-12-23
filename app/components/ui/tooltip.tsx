"use client";

import * as React from "react";
import { cn } from "./cn";

export interface TooltipProps {
  content: React.ReactNode;
  side?: "top" | "bottom";
  /** "end" pins the bubble's right edge to the trigger instead of centring it. */
  align?: "center" | "end";
  /** Keeps the bubble hidden while focus or hover should not show help. */
  disabled?: boolean;
  children: React.ReactNode;
  className?: string;
  bubbleClassName?: string;
}

/**
 * راهنمای ابزار (adapted from vibefarsi.ir/components/tooltip).
 * CSS-only: shows on hover and keyboard focus, with no positioning library.
 */
export function Tooltip({
  content,
  side = "top",
  align = "center",
  disabled = false,
  children,
  className,
  bubbleClassName,
}: TooltipProps) {
  const id = React.useId();
  return (
    <span className={cn("group/tt relative inline-flex", className)}>
      <span
        aria-describedby={disabled ? undefined : id}
        className="inline-flex"
      >
        {children}
      </span>
      <span
        id={id}
        role="tooltip"
        aria-hidden={disabled ? true : undefined}
        className={cn(
          "pointer-events-none absolute z-tooltip w-max max-w-60 rounded-control bg-foreground px-2.5 py-1.5 text-xs font-medium leading-5 text-background shadow transition-opacity duration-150",
          align === "end" ? "right-0" : "left-1/2 -translate-x-1/2",
          side === "top" ? "bottom-full mb-2" : "top-full mt-2",
          disabled
            ? "invisible opacity-0"
            : "opacity-0 group-focus-within/tt:opacity-100 group-hover/tt:opacity-100",
          bubbleClassName,
        )}
      >
        {content}
        <span
          aria-hidden="true"
          className={cn(
            "absolute size-2 rotate-45 bg-foreground",
            align === "end" ? "right-3" : "left-1/2 -translate-x-1/2",
            side === "top" ? "-bottom-1" : "-top-1",
          )}
        />
      </span>
    </span>
  );
}
