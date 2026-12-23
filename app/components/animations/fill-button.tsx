"use client";

import {
  Children,
  cloneElement,
  isValidElement,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FocusEvent,
  type MutableRefObject,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  type Ref,
} from "react";
import {
  buttonClass,
  variantFillClasses,
  type Size,
  type Variant,
} from "~/components/ui/button-styles";
import { cn } from "~/components/ui/cn";

type FillState = { x: number; y: number; size: number; on: boolean };

type FillButtonBaseProps = {
  variant?: Variant;
  size?: Size;
  /** Colour of the flood. */
  fillClassName?: string;
  /** Text colour while filled. */
  activeTextClassName?: string;
  className?: string;
  children?: ReactNode;
  /** Applies the same fill to the single child element (e.g. a router Link). */
  asChild?: boolean;
  /** Skip the shared button geometry/palette; `className` owns the whole look. */
  unstyled?: boolean;
};

type FillButtonProps = FillButtonBaseProps &
  Omit<ButtonHTMLAttributes<HTMLButtonElement>, keyof FillButtonBaseProps>;

type ChildProps = {
  className?: string;
  children?: ReactNode;
  onPointerEnter?: (event: PointerEvent<HTMLElement>) => void;
  onPointerLeave?: (event: PointerEvent<HTMLElement>) => void;
  onFocus?: (event: FocusEvent<HTMLElement>) => void;
  onBlur?: (event: FocusEvent<HTMLElement>) => void;
  ref?: Ref<HTMLElement>;
};

/**
 * دکمه‌ی پرشونده. On hover a circle of colour grows from the exact point where
 * the pointer enters and floods the button; on leave it drains back out
 * through the point where the pointer left. Keyboard focus fills from the
 * centre. No keyframes needed, just a transition.
 */
export function FillButton({
  variant = "outline",
  size = "md",
  fillClassName,
  activeTextClassName = "text-white",
  className,
  children,
  asChild = false,
  unstyled = false,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  ...props
}: FillButtonProps) {
  const ref = useRef<HTMLElement>(null);
  const [fill, setFill] = useState<FillState>({
    x: 0,
    y: 0,
    size: 0,
    on: false,
  });

  // Work in exact pixels with a circle large enough to reach every corner from
  // any entry point. Percentage sizing + aspect-ratio could leave corners
  // uncovered or glitch while the compositor clipped a resizing layer.
  const at = (event: PointerEvent<HTMLElement>, on: boolean) => {
    const node = ref.current;
    if (!node) {
      setFill((current) => ({ ...current, on }));
      return;
    }
    const rect = node.getBoundingClientRect();
    const size = Math.max(
      Math.ceil(Math.hypot(rect.width, rect.height) * 2),
      48,
    );
    setFill({
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      size,
      on,
    });
  };

  const centerFill = (on: boolean) => {
    const node = ref.current;
    if (!node) {
      setFill((current) => ({ ...current, on }));
      return;
    }
    const rect = node.getBoundingClientRect();
    setFill({
      x: rect.width / 2,
      y: rect.height / 2,
      size: Math.max(Math.ceil(Math.hypot(rect.width, rect.height) * 2), 48),
      on,
    });
  };

  const handlers = {
    onPointerEnter: (event: PointerEvent<HTMLElement>) => {
      at(event, true);
      onPointerEnter?.(event as PointerEvent<HTMLButtonElement>);
    },
    onPointerLeave: (event: PointerEvent<HTMLElement>) => {
      at(event, false);
      onPointerLeave?.(event as PointerEvent<HTMLButtonElement>);
    },
    onFocus: (event: FocusEvent<HTMLElement>) => {
      if (event.currentTarget.matches(":focus-visible")) {
        centerFill(true);
      }
      onFocus?.(event as FocusEvent<HTMLButtonElement>);
    },
    onBlur: (event: FocusEvent<HTMLElement>) => {
      setFill((current) => ({ ...current, on: false }));
      onBlur?.(event as FocusEvent<HTMLButtonElement>);
    },
  };

  const resolvedFill = fillClassName ?? variantFillClasses[variant];
  const classes = unstyled
    ? cn("relative isolate overflow-hidden", className)
    : cn(
        buttonClass({
          variant,
          size,
          className: cn(
            "relative isolate overflow-hidden transition-colors duration-200",
            className,
          ),
        }),
      );

  const renderInner = (content: ReactNode) => (
    <>
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute z-0 rounded-full transition-transform duration-300 ease-out will-change-transform motion-reduce:transition-none",
          resolvedFill,
        )}
        style={{
          left: fill.x,
          top: fill.y,
          width: fill.size,
          height: fill.size,
          transform: `translate(-50%, -50%) scale(${fill.on ? 1 : 0})`,
        }}
      />
      <span
        className={cn(
          "pointer-events-none relative z-10 inline-flex items-center justify-center gap-[inherit] transition-colors duration-200",
          fill.on && activeTextClassName,
        )}
      >
        {content}
      </span>
    </>
  );

  if (asChild) {
    const child = Children.toArray(children).find(isValidElement) as
      | ReactElement<ChildProps>
      | undefined;
    if (!child) return null;
    const childProps = child.props;
    const childRef = (child as unknown as { ref?: Ref<HTMLElement> }).ref;
    const setRef = (node: HTMLElement | null) => {
      ref.current = node;
      if (typeof childRef === "function") childRef(node);
      else if (childRef && typeof childRef === "object") {
        (childRef as MutableRefObject<HTMLElement | null>).current = node;
      }
    };

    return cloneElement(child, {
      ref: setRef,
      className: cn(classes, childProps.className),
      onPointerEnter: (event: PointerEvent<HTMLElement>) => {
        handlers.onPointerEnter(event);
        childProps.onPointerEnter?.(event);
      },
      onPointerLeave: (event: PointerEvent<HTMLElement>) => {
        handlers.onPointerLeave(event);
        childProps.onPointerLeave?.(event);
      },
      onFocus: (event: FocusEvent<HTMLElement>) => {
        handlers.onFocus(event);
        childProps.onFocus?.(event);
      },
      onBlur: (event: FocusEvent<HTMLElement>) => {
        handlers.onBlur(event);
        childProps.onBlur?.(event);
      },
      children: renderInner(childProps.children),
    });
  }

  return (
    <button
      ref={ref as Ref<HTMLButtonElement>}
      type={props.type ?? "button"}
      {...props}
      {...handlers}
      className={classes}
    >
      {renderInner(children)}
    </button>
  );
}

type DangerHoverButtonProps = Omit<
  FillButtonProps,
  "fillClassName" | "activeTextClassName"
>;

/**
 * دکمه‌ی انصراف / خروج. A neutral fill button whose hover flood is red, used
 * for cancel, logout and other dismissive actions. Uses the same fill-button
 * entrance as every other FillButton.
 */
export function DangerHoverButton({
  variant = "ghost",
  className,
  ...props
}: DangerHoverButtonProps) {
  return (
    <FillButton
      {...props}
      variant={variant}
      fillClassName="bg-danger-600"
      activeTextClassName="text-white"
      className={cn(
        "hover:bg-transparent!",
        variant === "outline" && "hover:border-danger-400!",
        className,
      )}
    />
  );
}
