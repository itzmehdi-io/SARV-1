"use client";

import {
  useEffect,
  useRef,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { cn } from "~/components/ui/cn";

/**
 * هیروی ورودی. A hero section that assembles itself in sequence: the eyebrow
 * pops, the headline rises line by line out of masks, the description clears
 * from blur, the actions float up and an optional footer follows. Behind it a
 * soft spotlight tracks the pointer over a faint grid. Requires the `pop`,
 * `line-rise`, `blur-in`, `fade-up` and `hero-grid-in` keyframes.
 */
export function HeroIntro({
  eyebrow,
  title,
  description,
  actions,
  footer,
  spotlight = true,
  compact = false,
  className,
  titleClassName,
  descriptionClassName,
  eyebrowClassName,
  actionsClassName,
  footerClassName,
  style,
}: {
  eyebrow?: ReactNode;
  /** One entry per headline line. */
  title: ReactNode[];
  description?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  /** Pointer-following glow behind the content. */
  spotlight?: boolean;
  /** Faster, shorter choreography for small screens. */
  compact?: boolean;
  className?: string;
  titleClassName?: string;
  descriptionClassName?: string;
  eyebrowClassName?: string;
  actionsClassName?: string;
  footerClassName?: string;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLElement>(null);
  const spotlightRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef(0);
  const pendingRef = useRef<{ x: number; y: number } | null>(null);
  const ease = "cubic-bezier(0.16,1,0.3,1)";
  const pace = compact
    ? {
        base: 40,
        step: 45,
        line: 45,
        popDur: 240,
        titleDur: 420,
        descDur: 340,
        actionDur: 340,
        descGap: 80,
        actionGap: 140,
        footerGap: 70,
        gridDur: 450,
      }
    : {
        base: 70,
        step: 65,
        line: 65,
        popDur: 300,
        titleDur: 500,
        descDur: 400,
        actionDur: 400,
        descGap: 120,
        actionGap: 180,
        footerGap: 90,
        gridDur: 600,
      };
  const t = (step: number) => pace.base + step * pace.step;
  const titleEnd = t(1) + (title.length - 1) * pace.line;
  const actionsDelay = titleEnd + pace.actionGap;

  // Move the glow with direct style writes in a throttled frame instead of
  // React state: pointer motion must never re-render the whole hero.
  useEffect(
    () => () => {
      if (frameRef.current) window.cancelAnimationFrame(frameRef.current);
    },
    [],
  );

  function handlePointerMove(event: PointerEvent<HTMLElement>) {
    if (!spotlight || event.pointerType !== "mouse") return;
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    pendingRef.current = {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
    if (frameRef.current) return;
    frameRef.current = window.requestAnimationFrame(() => {
      frameRef.current = 0;
      const node = spotlightRef.current;
      const pos = pendingRef.current;
      if (!node || !pos) return;
      node.style.left = `${Math.round(pos.x - 210)}px`;
      node.style.top = `${Math.round(pos.y - 210)}px`;
      node.style.opacity = "1";
    });
  }

  function handlePointerLeave() {
    pendingRef.current = null;
    if (frameRef.current) {
      window.cancelAnimationFrame(frameRef.current);
      frameRef.current = 0;
    }
    if (spotlightRef.current) spotlightRef.current.style.opacity = "0";
  }

  return (
    <section
      ref={ref}
      onPointerMove={spotlight ? handlePointerMove : undefined}
      onPointerLeave={spotlight ? handlePointerLeave : undefined}
      style={style}
      className={cn(
        "relative isolate flex flex-col items-center overflow-hidden px-6 py-16 text-center",
        className,
      )}
    >
      {/* Faint grid that fades out toward the edges. */}
      <div
        aria-hidden="true"
        data-anim="hero-grid-in"
        className="absolute inset-0 -z-20 opacity-60 [mask-image:radial-gradient(ellipse_at_center,black_20%,transparent_70%)]"
        style={{
          backgroundImage:
            "linear-gradient(to right, var(--hero-grid-color, color-mix(in oklab, var(--foreground) 8%, transparent)) 1px, transparent 1px), linear-gradient(to bottom, var(--hero-grid-color, color-mix(in oklab, var(--foreground) 8%, transparent)) 1px, transparent 1px)",
          backgroundSize: "32px 32px",
          animation: `hero-grid-in ${pace.gridDur}ms ease both`,
        }}
      />
      {spotlight ? (
        <div
          ref={spotlightRef}
          aria-hidden="true"
          className="pointer-events-none absolute -z-10 size-[420px] rounded-full opacity-0 transition-opacity duration-300"
          style={{
            left: -210,
            top: -210,
            background:
              "radial-gradient(circle, var(--hero-spot-color, color-mix(in oklab, var(--foreground) 12%, transparent)), transparent 65%)",
          }}
        />
      ) : null}

      {eyebrow != null ? (
        <div
          data-anim="pop"
          className={cn("mb-5", eyebrowClassName)}
          style={{ animation: `pop ${pace.popDur}ms ${ease} ${t(0)}ms both` }}
        >
          {eyebrow}
        </div>
      ) : null}

      <h1
        className={cn(
          "max-w-3xl text-balance text-4xl font-black leading-[1.25] tracking-tight sm:text-5xl",
          titleClassName,
        )}
      >
        {title.map((line, index) => (
          <span
            key={index}
            className="-my-[0.12em] block overflow-hidden py-[0.12em]"
          >
            <span
              data-anim="line-rise"
              className="block"
              style={{
                animation: `line-rise ${pace.titleDur}ms ${ease} ${t(1) + index * pace.line}ms both`,
              }}
            >
              {line}
            </span>
          </span>
        ))}
      </h1>

      {description != null ? (
        <p
          data-anim="blur-in"
          className={cn(
            "mt-5 max-w-xl text-pretty text-base leading-8",
            descriptionClassName ?? "text-muted-foreground",
          )}
          style={{
            animation: `blur-in ${pace.descDur}ms ${ease} ${titleEnd + pace.descGap}ms both`,
          }}
        >
          {description}
        </p>
      ) : null}

      {actions != null ? (
        <div
          data-anim="fade-up"
          className={cn(
            "mt-8 flex flex-wrap items-center justify-center gap-3",
            actionsClassName,
          )}
          style={{
            animation: `fade-up ${pace.actionDur}ms ${ease} ${actionsDelay}ms both`,
          }}
        >
          {actions}
        </div>
      ) : null}

      {footer != null ? (
        <div
          data-anim="fade-up"
          className={cn("mt-8 w-full", footerClassName)}
          style={{
            animation: `fade-up ${pace.actionDur}ms ${ease} ${actionsDelay + pace.footerGap}ms both`,
          }}
        >
          {footer}
        </div>
      ) : null}
    </section>
  );
}
