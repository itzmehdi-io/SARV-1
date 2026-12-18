import type { MouseEvent } from "react";

const INTERACTIVE_SELECTOR =
  'a, button, input, select, textarea, label, summary, [role="button"], [role="link"], [role="menuitem"], [role="checkbox"], [role="switch"], [data-row-ignore]';

/**
 * True when a click landed on (or inside) a control of the row — a link, a
 * button, an input, etc. Clickable rows use this to leave those clicks alone
 * so their own action runs instead of navigating away.
 */
export function isInteractiveTarget(event: MouseEvent): boolean {
  const target = event.target as HTMLElement | null;
  if (!target || typeof target.closest !== "function") return false;
  return Boolean(target.closest(INTERACTIVE_SELECTOR));
}

/** A row click that also ignores drag-selections of text inside the row. */
export function isRowNavigationClick(event: MouseEvent): boolean {
  if (isInteractiveTarget(event)) return false;
  const selection = typeof window !== "undefined" ? window.getSelection?.() : null;
  if (selection && selection.toString().length > 0) return false;
  return true;
}
