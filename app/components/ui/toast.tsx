import {
  isValidElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";
import { getOverlayRoot } from "./overlay";

type ToastPosition = "bottom-left" | "bottom-right";
type ToastTone = "success" | "error" | "info" | "warning";

const toastHosts = new Map<ToastPosition, HTMLElement>();
const activeToasts = new Set<number>();
const toastListeners = new Set<() => void>();
const MAX_VISIBLE_TOASTS = 3;
let toastSeq = 0;
let toastRevision = 0;

// Burst protection for rapid clicks (for example smashing Save): when more
// than 3 toasts are requested inside 3 seconds, further toasts stay hidden for
// 5 seconds. Clicks at 1s intervals or slower never cross the threshold.
const TOAST_WINDOW_MS = 3_000;
const TOAST_MAX_PER_WINDOW = 3;
const TOAST_BLOCK_MS = 5_000;
let toastTriggerTimes: number[] = [];
let toastBlockedUntil = 0;
const toastTriggerDecisions = new Map<number, boolean>();

function subscribeToastStore(listener: () => void) {
  toastListeners.add(listener);
  return () => {
    toastListeners.delete(listener);
  };
}

function getToastRevision() {
  return toastRevision;
}

/** Wake suppressed toasts so a freed visible slot can be claimed. */
function notifyToastChange() {
  toastRevision += 1;
  for (const listener of toastListeners) listener();
}

function decideToastTrigger(instance: number): boolean {
  const previous = toastTriggerDecisions.get(instance);
  if (previous !== undefined) return previous;
  const now = Date.now();
  let allowed = false;
  if (now >= toastBlockedUntil) {
    toastTriggerTimes = toastTriggerTimes.filter(
      (at) => now - at < TOAST_WINDOW_MS,
    );
    if (toastTriggerTimes.length >= TOAST_MAX_PER_WINDOW) {
      toastBlockedUntil = now + TOAST_BLOCK_MS;
      toastTriggerTimes = [];
    } else {
      toastTriggerTimes.push(now);
      allowed = true;
    }
  }
  toastTriggerDecisions.set(instance, allowed);
  return allowed;
}

const toastKeyIds = new WeakMap<object, number>();
let toastKeySeq = 0;

/**
 * Stable-per-value key that becomes a fresh key whenever the action/result
 * object is replaced. Use it to let a repeated message (e.g. saving settings
 * twice) mount a new Toast instead of reusing the hidden previous one.
 */
export function toastKey(value: unknown): string {
  if (
    (typeof value === "object" && value !== null) ||
    typeof value === "function"
  ) {
    const object = value as object;
    let id = toastKeyIds.get(object);
    if (!id) {
      id = ++toastKeySeq;
      toastKeyIds.set(object, id);
    }
    return `toast-${id}`;
  }
  return `toast-${typeof value}-${String(value ?? "")}`;
}

function flattenText(node: ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join(" ");
  if (isValidElement(node)) {
    return flattenText((node.props as { children?: ReactNode }).children);
  }
  return "";
}

/**
 * One fixed host per corner so simultaneous toasts stack in a single column
 * instead of overlapping. The host is anchored to the bottom and grows upward;
 * each toast keeps a monotonic `order` so the newest one sits at the bottom.
 */
function getToastHost(position: ToastPosition): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const existing = toastHosts.get(position);
  if (existing?.isConnected) return existing;
  const host = document.createElement("div");
  host.className = cn(
    "no-print pointer-events-none fixed bottom-[max(1rem,env(safe-area-inset-bottom))] z-toast flex w-[min(22rem,calc(100vw-2rem))] flex-col gap-2",
    position === "bottom-left"
      ? "left-[max(1rem,env(safe-area-inset-left))]"
      : "right-[max(1rem,env(safe-area-inset-right))]",
  );
  // The toast column lives inside the overlay root, above modals and menus.
  (getOverlayRoot() ?? document.body).appendChild(host);
  toastHosts.set(position, host);
  return host;
}

export function Toast({
  tone = "success",
  title,
  children,
  className,
  autoHideMs = 4500,
  position = "bottom-left",
}: {
  tone?: ToastTone;
  title?: string;
  children?: ReactNode;
  className?: string;
  autoHideMs?: number;
  position?: ToastPosition;
}) {
  const map: Record<ToastTone, string> = {
    success: "border-success-200 bg-success-50 text-success-800",
    info: "border-info-200 bg-info-50 text-info-800",
    warning: "border-warning-200 bg-warning-50 text-warning-800",
    error: "border-danger-200 bg-danger-50 text-danger-800",
  };
  const icons: Record<ToastTone, IconName> = {
    info: "info",
    success: "check-circle",
    warning: "warning",
    error: "warning",
  };

  const instanceRef = useRef(0);
  if (instanceRef.current === 0) instanceRef.current = ++toastSeq;
  const instance = instanceRef.current;
  const persistent = autoHideMs === 0;
  // Request-feedback bursting is meant for repeated success/info messages.
  // Errors and warnings are the user's only signal that something failed, so
  // they must never be swallowed by the burst limiter.
  const urgent = tone === "error" || tone === "warning";
  const [throttled] = useState(() =>
    // Persistent notices (autoHideMs = 0) are not request feedback, and SSR
    // must not consume the per-browser trigger window.
    persistent || urgent || typeof window === "undefined"
      ? false
      : !decideToastTrigger(instance),
  );
  // Errors need enough reading time even when a call site uses the default
  // duration; a shorter explicit value is raised to a safe floor.
  const hideAfterMs =
    tone === "error" && autoHideMs > 0 ? Math.max(autoHideMs, 7_000) : autoHideMs;
  const [hidden, setHidden] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [paused, setPaused] = useState(false);
  const revision = useSyncExternalStore(
    subscribeToastStore,
    getToastRevision,
    getToastRevision,
  );

  const contentKey = useMemo(
    () => `${position}|${tone}|${title ?? ""}|${flattenText(children)}`.trim(),
    [position, tone, title, children],
  );

  useEffect(() => {
    setHost(getToastHost(position));
  }, [position]);

  // New content in a reused Toast starts visible again instead of inheriting
  // the previous message's hidden/dismissed state.
  useEffect(() => {
    setHidden(false);
    setSuppressed(false);
  }, [contentKey]);

  // Claim one of the visible slots; re-check whenever another toast releases
  // its slot. Suppressed toasts stay mounted and appear once space frees up.
  useEffect(() => {
    if (hidden || throttled) return;
    if (activeToasts.has(instance)) return;
    if (activeToasts.size >= MAX_VISIBLE_TOASTS) {
      setSuppressed(true);
      return;
    }
    activeToasts.add(instance);
    setSuppressed(false);
  }, [hidden, throttled, revision, instance]);

  // A hidden toast no longer occupies a visible slot.
  useEffect(() => {
    if (!hidden) return;
    if (activeToasts.delete(instance)) notifyToastChange();
  }, [hidden, instance]);

  // Release on unmount so suppressed toasts can retry.
  useEffect(() => {
    return () => {
      toastTriggerDecisions.delete(instance);
      if (activeToasts.delete(instance)) notifyToastChange();
    };
  }, [instance]);

  useEffect(() => {
    if (!hideAfterMs || paused || suppressed || hidden || throttled) return;
    const timer = window.setTimeout(() => setHidden(true), hideAfterMs);
    return () => window.clearTimeout(timer);
  }, [hideAfterMs, paused, suppressed, hidden, throttled]);

  if (throttled || hidden || suppressed) return null;

  const node = (
    <div
      className={cn(
        "toast-in pointer-events-auto flex w-full items-start gap-2.5 rounded-xl border px-4 py-3 text-xs leading-6 shadow-pop max-sm:gap-2 max-sm:px-3 max-sm:py-2.5 max-sm:leading-5",
        map[tone],
        className,
      )}
      style={{ order: instance }}
      role={tone === "error" ? "alert" : "status"}
      aria-live={tone === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
    >
      <Icon name={icons[tone]} className="mt-0.5 h-4 w-4 shrink-0" />
      <div className="min-w-0 flex-1">
        {title ? <p className="font-bold">{title}</p> : null}
        {children}
      </div>
      <button
        type="button"
        onClick={() => setHidden(true)}
        className="relative shrink-0 rounded-md p-0.5 text-current/70 transition-colors after:absolute after:-inset-3 after:content-[''] hover:bg-ink-950/5 hover:text-current"
        aria-label="بستن پیام"
      >
        <Icon name="x" className="h-3.5 w-3.5" />
      </button>
    </div>
  );

  // Render in a portal so toasts sit in the viewport corner regardless of any
  // transformed/overflow-hidden ancestor (modals, cards, scroll areas). The
  // shared host stacks them when several are visible at once.
  return host ? createPortal(node, host) : null;
}
