"use client";

import {
  forwardRef,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type MouseEvent,
  type ReactNode,
} from "react";
import { Icon, type IconName } from "~/components/icons";
import { buttonClass } from "~/components/ui/button-styles";
import type { Size, Variant } from "~/components/ui/button-styles";
import { cn } from "~/components/ui/cn";
import { Spinner } from "~/components/ui/states";

type Ripple = { id: number; x: number; y: number };

/**
 * دکمه‌ی موجی. A ring expands from the tap point, giving touch feedback in
 * mobile. Requires the `ripple` keyframes.
 */
export const RippleButton = forwardRef<
  HTMLButtonElement,
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & {
    variant?: Variant;
    size?: Size;
    loading?: boolean;
    icon?: IconName;
    children?: ReactNode;
  }
>(function RippleButton(
  {
    variant = "primary",
    size = "md",
    loading,
    icon,
    children,
    className,
    disabled,
    type,
    onClick,
    ...props
  },
  ref,
) {
  const [ripples, setRipples] = useState<Ripple[]>([]);
  const nextId = useRef(0);
  const timers = useRef<number[]>([]);

  useEffect(
    () => () => {
      for (const timer of timers.current) window.clearTimeout(timer);
      timers.current = [];
    },
    [],
  );

  function handleClick(event: MouseEvent<HTMLButtonElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    // Keyboard activation reports detail=0 and client coordinates of 0, so
    // grow the ring from the centre of the button instead of its corner.
    const keyboard = event.detail === 0;
    const x = keyboard ? rect.width / 2 : event.clientX - rect.left;
    const y = keyboard ? rect.height / 2 : event.clientY - rect.top;
    const id = ++nextId.current;
    setRipples((current) => [...current, { id, x, y }]);
    const timer = window.setTimeout(() => {
      setRipples((current) => current.filter((item) => item.id !== id));
      timers.current = timers.current.filter((t) => t !== timer);
    }, 650);
    timers.current.push(timer);
    onClick?.(event);
  }

  return (
    <button
      ref={ref}
      type={type ?? "submit"}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClass({
        variant,
        size,
        className: cn("relative isolate overflow-hidden", className),
      })}
      onClick={handleClick}
      {...props}
    >
      {ripples.map((ripple) => (
        <span
          key={ripple.id}
          aria-hidden="true"
          data-anim="ripple"
          className="ripple-dot pointer-events-none absolute size-10 rounded-full bg-current"
          style={{
            left: ripple.x,
            top: ripple.y,
            animation: "ripple 0.65s ease-out forwards",
          }}
        />
      ))}
      <span className="relative z-10 inline-flex items-center justify-center gap-2">
        {loading ? (
          <Spinner className="h-4 w-4" />
        ) : icon ? (
          <Icon name={icon} className="h-4 w-4" />
        ) : null}
        {children}
      </span>
    </button>
  );
});
