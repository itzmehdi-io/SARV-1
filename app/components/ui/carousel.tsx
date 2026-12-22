"use client";

import * as React from "react";
import { Icon } from "~/components/icons";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./cn";

export interface CarouselProps {
  children: React.ReactNode[];
  /** Fraction of the viewport each slide takes (1 = one per view, 0.5 = two). */
  slideWidth?: number;
  showDots?: boolean;
  ariaLabel?: string;
  className?: string;
}

/**
 * اسلایدر تصویر (adapted from vibefarsi.ir/components/carousel).
 * Native RTL scroll-snap: the first slide sits at the right and «بعدی» scrolls
 * left. In RTL `scrollLeft` starts at 0 and goes negative, so navigation works
 * with `|scrollLeft|` and a negative `scrollTo` target. No JS animation loop,
 * no motion library — scrolling is handled entirely by the browser.
 */
export function Carousel({
  children,
  slideWidth = 1,
  showDots = true,
  ariaLabel = "اسلایدر",
  className,
}: CarouselProps) {
  const track = React.useRef<HTMLDivElement>(null);
  const frame = React.useRef(0);
  const [index, setIndex] = React.useState(0);
  const slides = React.Children.toArray(children);
  const count = slides.length;

  const step = () =>
    track.current ? track.current.clientWidth * slideWidth : 0;

  const onScroll = () => {
    if (frame.current) return;
    frame.current = window.requestAnimationFrame(() => {
      frame.current = 0;
      const el = track.current;
      const width = step();
      if (!el || !width) return;
      const next = Math.min(
        count - 1,
        Math.max(0, Math.round(Math.abs(el.scrollLeft) / width)),
      );
      setIndex((prev) => (prev === next ? prev : next));
    });
  };

  React.useEffect(
    () => () => {
      if (frame.current) window.cancelAnimationFrame(frame.current);
    },
    [],
  );

  const go = (i: number) => {
    const el = track.current;
    if (!el || count === 0) return;
    const target = Math.max(0, Math.min(count - 1, i));
    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    // Negative = toward the left in RTL.
    el.scrollTo({
      left: -target * step(),
      behavior: reduced ? "instant" : "smooth",
    });
    setIndex(target);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (count < 2) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      go(index + 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      go(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      go(0);
    } else if (event.key === "End") {
      event.preventDefault();
      go(count - 1);
    }
  };

  const nav =
    "absolute top-1/2 z-10 flex size-9 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-ink-200 bg-card/95 text-ink-700 shadow-md transition-colors hover:border-brand-300 hover:text-brand-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 disabled:pointer-events-none disabled:opacity-40 sm:size-10";

  return (
    <div
      className={cn("relative", className)}
      role="region"
      aria-roledescription="carousel"
      aria-label={ariaLabel}
      tabIndex={0}
      onKeyDown={onKeyDown}
    >
      <div
        ref={track}
        dir="rtl"
        onScroll={onScroll}
        className="flex snap-x snap-mandatory overflow-x-auto scroll-smooth motion-reduce:scroll-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {slides.map((child, i) => (
          <div
            key={i}
            className="shrink-0 snap-start px-1.5"
            style={{ width: `${slideWidth * 100}%` }}
            role="group"
            aria-roledescription="slide"
            aria-label={`${toPersianDigits(i + 1)} از ${toPersianDigits(count)}`}
          >
            {child}
          </div>
        ))}
      </div>
      {count > 1 ? (
        <>
          <button
            type="button"
            aria-label="اسلاید قبلی"
            onClick={() => go(index - 1)}
            disabled={index === 0}
            className={cn(nav, "start-2")}
          >
            <Icon name="chevron-right" className="size-4" />
          </button>
          <button
            type="button"
            aria-label="اسلاید بعدی"
            onClick={() => go(index + 1)}
            disabled={index >= count - 1}
            className={cn(nav, "end-2")}
          >
            <Icon name="chevron-left" className="size-4" />
          </button>
        </>
      ) : null}
      {showDots && count > 1 ? (
        <div className="mt-3 flex justify-center gap-1.5" role="tablist" aria-label="انتخاب اسلاید">
          {Array.from({ length: count }, (_, i) => (
            <button
              key={i}
              type="button"
              role="tab"
              aria-selected={i === index}
              aria-label={`اسلاید ${toPersianDigits(i + 1)}`}
              onClick={() => go(i)}
              className={cn(
                "h-1.5 cursor-pointer rounded-full transition-all focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600",
                i === index
                  ? "w-5 bg-brand-700"
                  : "w-1.5 bg-ink-300 hover:bg-ink-400",
              )}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
