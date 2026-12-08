import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router";
import { Icon } from "../icons";
import { cn } from "../ui";
import { toPersianDigits } from "~/shared/persian";
import type { TourStep } from "./types";

type Hole = { top: number; left: number; width: number; height: number };

type TipPosition = {
  top: number;
  left: number;
  placement: "top" | "bottom";
  arrowX: number;
  showArrow: boolean;
};

const TIP_WIDTH = 380;
const GAP = 16;

function clamp(value: number, min: number, max: number) {
  return Math.min(Math.max(value, min), max);
}

export function TourHost({
  steps,
  index,
  onNext,
  onPrev,
  onClose,
  label = "راهنمای پنل",
  tourTitle,
}: {
  steps: TourStep[];
  index: number;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  label?: string;
  tourTitle?: string;
}) {
  const step = steps[index];
  const location = useLocation();
  const navigate = useNavigate();
  const tipRef = useRef<HTMLDivElement | null>(null);
  const onNextRef = useRef(onNext);
  const autoSkipped = useRef<string | null>(null);
  const [status, setStatus] = useState<"waiting" | "ready" | "missing">(
    "waiting",
  );
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [tip, setTip] = useState<TipPosition | null>(null);

  useEffect(() => {
    onNextRef.current = onNext;
  }, [onNext]);

  const total = steps.length;
  const isLast = index >= total - 1;

  // Track the viewport so the spotlight and tooltip can reflow on resize.
  useEffect(() => {
    const update = () =>
      setViewport({ width: window.innerWidth, height: window.innerHeight });
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  // Navigate to the step's page, then wait for its target to render, measure
  // it and keep the spotlight glued to it while the page scrolls into place.
  useEffect(() => {
    if (!step) return;
    if (step.route !== location.pathname) {
      setStatus("waiting");
      setRect(null);
      navigate(step.route);
      return;
    }

    let cancelled = false;
    let frame = 0;
    let scrollFrame = 0;
    let lockTimer = 0;
    let unlocked = true;
    const previousOverflow = document.body.style.overflow;
    const startedAt = performance.now();
    const selector = `[data-tour-id="${step.target}"]`;
    const find = () => document.querySelector<HTMLElement>(selector);

    const updateRect = () => {
      const node = find();
      if (node && !cancelled) setRect(node.getBoundingClientRect());
    };

    const onScroll = () => {
      cancelAnimationFrame(scrollFrame);
      scrollFrame = requestAnimationFrame(updateRect);
    };

    const lockScroll = () => {
      if (unlocked) {
        document.body.style.overflow = "hidden";
        unlocked = false;
      }
    };

    const reveal = () => {
      if (cancelled) return;
      const node = find();
      if (!node) {
        if (performance.now() - startedAt > 4500) {
          // Optional steps quietly move on instead of blocking the tour.
          if (step.optional && autoSkipped.current !== step.id) {
            autoSkipped.current = step.id;
            onNextRef.current();
            return;
          }
          setStatus("missing");
          return;
        }
        frame = requestAnimationFrame(reveal);
        return;
      }

      setStatus("ready");
      setRect(node.getBoundingClientRect());
      window.addEventListener("scroll", onScroll, true);

      const header = document.querySelector("header");
      const headerHeight = header?.getBoundingClientRect().height ?? 96;
      const targetTop =
        window.scrollY + node.getBoundingClientRect().top - headerHeight - 18;
      const top = Math.max(0, targetTop);
      const distance = Math.abs(top - window.scrollY);
      const reduceMotion = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;

      if (distance > 4) {
        window.scrollTo({
          top,
          behavior: reduceMotion ? "auto" : "smooth",
        });
        lockTimer = window.setTimeout(lockScroll, 780);
      } else {
        lockScroll();
      }
    };

    setStatus("waiting");
    setRect(null);
    frame = requestAnimationFrame(reveal);

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollFrame);
      window.clearTimeout(lockTimer);
      window.removeEventListener("scroll", onScroll, true);
      document.body.style.overflow = previousOverflow;
    };
  }, [step, location.pathname, navigate]);

  // Position the tooltip next to the spotlight after it has been rendered.
  useLayoutEffect(() => {
    if (status !== "ready" || !rect || !step) return;
    const tipEl = tipRef.current;
    if (!tipEl || viewport.width === 0) return;

    if (viewport.width < 640) {
      setTip(null);
      return;
    }

    const pad = step.padding ?? 10;
    const hole: Hole = {
      top: rect.top - pad,
      left: rect.left - pad,
      width: rect.width + pad * 2,
      height: rect.height + pad * 2,
    };
    const tipHeight = tipEl.offsetHeight;
    const width = Math.min(TIP_WIDTH, viewport.width - 32);
    const spaceBelow = viewport.height - (hole.top + hole.height);
    const spaceAbove = hole.top;

    let placement: "top" | "bottom";
    if (step.placement === "top") placement = "top";
    else if (step.placement === "bottom") placement = "bottom";
    else
      placement =
        spaceBelow >= tipHeight + GAP + 12 || spaceBelow >= spaceAbove
          ? "bottom"
          : "top";

    let top =
      placement === "bottom"
        ? hole.top + hole.height + GAP
        : hole.top - tipHeight - GAP;
    const unclampedTop = top;
    top = clamp(top, 12, Math.max(12, viewport.height - tipHeight - 12));

    const left = clamp(
      hole.left + hole.width / 2 - width / 2,
      12,
      Math.max(12, viewport.width - width - 12),
    );

    const showArrow = Math.abs(top - unclampedTop) < 4;
    const arrowX = clamp(
      hole.left + hole.width / 2 - left,
      24,
      Math.max(24, width - 24),
    );

    setTip({
      top: Math.round(top),
      left: Math.round(left),
      placement,
      arrowX: Math.round(arrowX),
      showArrow,
    });
  }, [status, rect, step, viewport.width, viewport.height]);

  // Keyboard control + focus management.
  useEffect(() => {
    if (status === "ready") {
      tipRef.current?.focus({ preventScroll: true });
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        onNext();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        onPrev();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [status, onClose, onNext, onPrev]);

  const trapFocus = useCallback(
    (event: ReactKeyboardEvent<HTMLDivElement>) => {
      if (event.key !== "Tab") return;
      const panel = tipRef.current;
      if (!panel) return;
      const items = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => element.getClientRects().length > 0);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (event.shiftKey) {
        if (active === first || active === panel) {
          event.preventDefault();
          last.focus();
        }
      } else if (active === last) {
        event.preventDefault();
        first.focus();
      }
    },
    [],
  );

  if (!step) return null;

  const pad = step.padding ?? 10;
  const hole: Hole | null = rect
    ? {
        top: rect.top - pad,
        left: rect.left - pad,
        width: rect.width + pad * 2,
        height: rect.height + pad * 2,
      }
    : null;
  const isMobile = viewport.width > 0 && viewport.width < 640;
  const progress = Math.round(((index + 1) / Math.max(1, total)) * 100);
  const tipWidth =
    viewport.width > 0 ? Math.min(TIP_WIDTH, viewport.width - 32) : TIP_WIDTH;
  const tipStyle: CSSProperties = isMobile
    ? {}
    : {
        width: tipWidth,
        top: tip ? tip.top : -9999,
        left: tip ? tip.left : -9999,
        opacity: tip ? 1 : 0,
      };

  return createPortal(
    <div
      className="fixed inset-0 z-[80]"
      role="dialog"
      aria-modal="true"
      aria-label={`${label} — مرحله ${toPersianDigits(index + 1)} از ${toPersianDigits(total)}`}
    >
      {/* Click shield: keeps the page underneath inert during the tour. */}
      <div
        aria-hidden="true"
        className="absolute inset-0"
        onMouseDown={(event) => event.preventDefault()}
      />

      {/* Waiting backdrop while the next page/target is being prepared. */}
      {!hole ? (
        <div aria-hidden="true" className="absolute inset-0 bg-slate-950/60" />
      ) : null}

      {/* Spotlight: a transparent window with a giant shadow that dims the rest. */}
      {hole ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute rounded-2xl"
          style={{
            top: hole.top,
            left: hole.left,
            width: hole.width,
            height: hole.height,
            boxShadow: "0 0 0 9999px var(--tour-scrim)",
            transition:
              "top 320ms cubic-bezier(0.22,1,0.36,1), left 320ms cubic-bezier(0.22,1,0.36,1), width 320ms cubic-bezier(0.22,1,0.36,1), height 320ms cubic-bezier(0.22,1,0.36,1)",
          }}
        >
          <span className="tour-hole-ring" />
          <span className="tour-hole-pulse" />
        </div>
      ) : null}

      {status === "waiting" ? (
        <div className="pointer-events-none absolute inset-x-0 top-6 flex justify-center">
          <span className="tour-pill-in inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-2 text-[11px] font-bold text-ink-700 shadow-xl ring-1 ring-ink-900/10">
            <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
            در حال رفتن به بخش بعدی…
          </span>
        </div>
      ) : null}

      {status === "missing" ? (
        <div className="absolute inset-0 flex items-center justify-center p-4">
          <div
            ref={tipRef}
            tabIndex={-1}
            role="alertdialog"
            aria-label="بخش در دسترس نیست"
            className="tour-tip-in w-full max-w-sm rounded-2xl border border-ink-200 bg-white p-5 text-center shadow-2xl outline-none"
          >
            <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Icon name="warning" className="h-5 w-5" />
            </span>
            <p className="mt-3 text-sm font-bold text-ink-900">
              این بخش در دسترس نیست
            </p>
            <p className="mt-1 text-xs leading-6 text-ink-500">
              ممکن است داده‌ای برای نمایش وجود نداشته باشد یا دسترسی این بخش
              برای حساب شما فعال نباشد. می‌توانی این مرحله را رد کنی.
            </p>
            <div className="mt-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="inline-flex h-9 items-center rounded-lg border border-ink-300 bg-white px-3 text-xs font-bold text-ink-600 transition hover:bg-ink-50"
              >
                پایان تور
              </button>
              <button
                type="button"
                onClick={onNext}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-3 text-xs font-bold text-white transition hover:bg-brand-800"
              >
                {isLast ? "پایان تور" : "مرحله بعد"}
                <Icon name="chevron-left" className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {status === "ready" ? (
        <div
          key={step.id}
          ref={tipRef}
          tabIndex={-1}
          onKeyDown={trapFocus}
          role="document"
          aria-live="polite"
          style={tipStyle}
          className={cn(
            "tour-tip-in fixed z-[85] flex flex-col overflow-visible rounded-2xl border border-ink-200 bg-white p-4 text-start shadow-2xl outline-none ring-1 ring-ink-900/[0.04]",
            isMobile
              ? "inset-x-3 bottom-3 max-h-[64vh] overflow-y-auto"
              : "max-h-[calc(100vh-24px)] overflow-y-auto",
          )}
        >
          {!isMobile && tip?.showArrow ? (
            <span
              aria-hidden="true"
              className={cn(
                "absolute h-3 w-3 rotate-45 border-ink-200 bg-white",
                tip.placement === "bottom"
                  ? "-top-1.5 border-s border-t"
                  : "-bottom-1.5 border-b border-e",
              )}
              style={{ left: tip.arrowX - 6 }}
            />
          ) : null}

          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
                <Icon name={step.icon ?? "info"} className="h-4.5 w-4.5" />
              </span>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-brand-700 dark:text-brand-300">
                  مرحله {toPersianDigits(index + 1)} از {toPersianDigits(total)}
                </p>
                <p className="truncate text-[10px] text-ink-400">
                  {tourTitle ?? `راهنمای ${total > 12 ? "کامل" : "سریع"} پنل`}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="بستن راهنما"
              className="-me-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-400 transition hover:bg-ink-100 hover:text-ink-700"
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>

          <h2 className="text-sm font-extrabold leading-6 text-ink-900">
            {step.title}
          </h2>
          <p className="mt-1.5 whitespace-pre-line text-xs leading-6 text-ink-500">
            {step.body}
          </p>

          {step.hint ? (
            <p className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-brand-50/70 px-2.5 py-2 text-[10px] leading-5 text-brand-800 dark:bg-brand-900/30 dark:text-brand-100">
              <Icon name="info" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              {step.hint}
            </p>
          ) : null}

          <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-ink-100">
            <div
              className="h-full rounded-full bg-gradient-to-l from-brand-400 to-brand-600 transition-all duration-500"
              style={{ width: `${progress}%` }}
            />
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 text-[10px] font-semibold text-ink-400 transition hover:text-ink-700"
            >
              رد کردن تور
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={onPrev}
                disabled={index === 0}
                className="inline-flex h-9 items-center gap-1 rounded-lg border border-ink-300 bg-white px-3 text-[11px] font-bold text-ink-700 transition hover:border-brand-400 hover:text-brand-700 disabled:pointer-events-none disabled:opacity-40"
              >
                <Icon name="chevron-right" className="h-3.5 w-3.5" />
                قبلی
              </button>
              <button
                type="button"
                onClick={onNext}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-700 px-3.5 text-[11px] font-bold text-white shadow-sm shadow-brand-600/20 transition hover:bg-brand-800"
              >
                {isLast ? "پایان تور" : "بعدی"}
                <Icon
                  name={isLast ? "check" : "chevron-left"}
                  className="h-3.5 w-3.5"
                />
              </button>
            </div>
          </div>

          {!isMobile ? (
            <p className="mt-2 text-center text-[9px] text-ink-300">
              کلیدهای ← و → برای جابه‌جایی · Esc برای بستن
            </p>
          ) : null}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
