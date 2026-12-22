"use client";

import * as React from "react";
import { Icon } from "~/components/icons";
import { cn } from "./cn";

export type BannerTone = "success" | "warning" | "danger" | "brand" | "neutral";

export interface BannerProps {
  message: React.ReactNode;
  /** Priority colours: green (normal), yellow (important), red (urgent). */
  tone?: BannerTone;
  /** Remembers dismissal in localStorage under this key. */
  storageKey?: string;
  onDismiss?: () => void;
  className?: string;
}

const toneClasses: Record<BannerTone, string> = {
  success: "bg-success-600 text-white",
  warning: "bg-warning-400 text-warning-950",
  danger: "bg-danger-600 text-white",
  brand: "bg-brand-700 text-white",
  neutral: "bg-ink-100 text-ink-800",
};

const listeners = new Set<() => void>();
const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};
function readDismissed(key?: string) {
  if (!key || typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

/**
 * نوار اعلان (adapted from vibefarsi.ir/blocks/banner, without the link).
 * A compact one-line announcement with a dismiss button. Priority colours stay
 * driven by the message label: green = normal, yellow = important, red = urgent.
 */
export function Banner({
  message,
  tone = "brand",
  storageKey,
  onDismiss,
  className,
}: BannerProps) {
  const [closed, setClosed] = React.useState(false);
  // Server renders the banner; stored dismissal is read on the client only
  // through a store so hydration stays in sync.
  const remembered = React.useSyncExternalStore(
    subscribe,
    () => readDismissed(storageKey),
    () => false,
  );

  function dismiss() {
    setClosed(true);
    onDismiss?.();
    if (storageKey) {
      try {
        window.localStorage.setItem(storageKey, "1");
      } catch {
        // Private mode / storage disabled.
      }
      listeners.forEach((cb) => cb());
    }
  }

  if (closed || remembered) return null;

  return (
    <div
      role="region"
      aria-label="اعلان"
      className={cn(
        "flex items-center justify-center gap-3 rounded-xl px-3 py-2 text-xs font-semibold leading-6 sm:px-4 sm:text-sm",
        toneClasses[tone],
        className,
      )}
    >
      <p className="min-w-0 flex-1 whitespace-pre-wrap text-center">{message}</p>
      <button
        type="button"
        onClick={dismiss}
        aria-label="بستن اعلان"
        className="ms-auto -me-1 flex size-7 shrink-0 items-center justify-center rounded-md opacity-80 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
      >
        <Icon name="x" className="size-4" />
      </button>
    </div>
  );
}
