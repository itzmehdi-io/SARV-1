import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";
import { FlipButton } from "../dui/flip-button";

export type Variant =
  | "primary"
  | "secondary"
  | "outline"
  | "ghost"
  | "danger"
  | "success"
  | "dark";

export type Size = "xs" | "sm" | "md" | "lg";

const variantClasses: Record<Variant, string> = {
  primary: "bg-brand-700 text-white hover:bg-brand-800 active:bg-brand-900",
  secondary:
    "bg-brand-50 text-brand-800 ring-1 ring-inset ring-brand-200 hover:bg-brand-100",
  outline:
    "border border-ink-300 bg-card text-ink-700 hover:border-brand-300 hover:bg-brand-50 hover:text-brand-800",
  ghost: "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
  danger: "bg-danger-600 text-white hover:bg-danger-700 active:bg-danger-800",
  success:
    "bg-cypress-600 text-white hover:bg-cypress-700 active:bg-cypress-800",
  dark: "bg-brand-900 text-white hover:bg-brand-950",
};

/**
 * The same colours as `variantClasses`, each marked important so they win over
 * whichever FlipButton variant sits underneath. Every value goes through a
 * token that flips with `.dark`, so a forced colour can never end up light-on-
 * light (or dark-on-dark) once the theme changes.
 */
const flipVariantClasses: Record<Variant, string> = {
  primary: "bg-brand-700! text-white! hover:bg-brand-800! active:bg-brand-900!",
  secondary:
    "bg-brand-50! text-brand-800! ring-1! ring-inset! ring-brand-200! hover:bg-brand-100!",
  outline:
    "border! border-ink-300! bg-card! text-ink-700! hover:border-brand-300! hover:bg-brand-50! hover:text-brand-800!",
  ghost: "text-ink-600! hover:bg-ink-100! hover:text-ink-900!",
  danger:
    "bg-danger-600! text-white! hover:bg-danger-700! active:bg-danger-800!",
  success:
    "bg-cypress-600! text-white! hover:bg-cypress-700! active:bg-cypress-800!",
  dark: "bg-brand-900! text-white! hover:bg-brand-950!",
};

/** Control radius: one step of the geometry scale, shared by buttons/inputs. */
const RADIUS = "rounded-[10px]";

const sizeClasses: Record<Size, string> = {
  xs: "h-8 gap-1 px-2.5 text-xs",
  sm: "h-9 gap-1.5 px-3 text-xs",
  md: "h-11 gap-2 px-4 text-sm",
  lg: "h-12 gap-2 px-6 text-[0.9375rem]",
};

/** FlipButton owns its own geometry, so the original height/padding/type are
 *  re-imposed with `!` to keep layouts byte-for-byte where they were. */
const flipSizeClasses: Record<Size, string> = {
  xs: "h-8! gap-1! px-2.5! text-xs!",
  sm: "h-9! gap-1.5! px-3! text-xs!",
  md: "h-11! gap-2! px-4! text-sm!",
  lg: "h-12! gap-2! px-6! text-[0.9375rem]!",
};

export function buttonClass(options?: {
  variant?: Variant;
  size?: Size;
  className?: string;
}): string {
  return cn(
    "inline-flex select-none items-center justify-center font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 disabled:pointer-events-none disabled:opacity-50",
    RADIUS,
    // Small controls keep a comfortable touch target on phones; the explicit
    // height sizes take over again from the `sm` breakpoint upwards.
    "min-h-11 sm:min-h-0",
    "active:scale-[0.99]",
    variantClasses[options?.variant ?? "primary"],
    sizeClasses[options?.size ?? "md"],
    options?.className,
  );
}

/** Shared class list for the FlipButton-backed Button and LinkButton. */
function flipClass(options: {
  variant?: Variant;
  size?: Size;
  className?: string;
}): string {
  return cn(
    "rounded-[10px]! font-semibold!",
    // Same touch target as before the pill treatment.
    "min-h-11 sm:min-h-0",
    flipVariantClasses[options.variant ?? "primary"],
    flipSizeClasses[options.size ?? "md"],
    options.className,
  );
}

export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    loading?: boolean;
    icon?: IconName;
  }
>(function Button(
  {
    variant = "primary",
    size = "md",
    className,
    loading,
    icon,
    children,
    disabled,
    type,
    ...props
  },
  ref,
) {
  return (
    <FlipButton
      ref={ref}
      // A bare <button> inside a form submits by default, so keep that
      // behaviour; an explicit type always wins.
      type={type ?? "submit"}
      variant="ghost"
      loading={loading}
      disabled={disabled}
      iconLeft={icon ? <Icon name={icon} className="h-4 w-4" /> : undefined}
      className={flipClass({ variant, size, className })}
      {...props}
    >
      {children}
    </FlipButton>
  );
});

export function LinkButton({
  variant = "primary",
  size = "md",
  className,
  icon,
  children,
  ...props
}: LinkProps & {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
}) {
  return (
    <FlipButton
      asChild
      variant="ghost"
      iconLeft={icon ? <Icon name={icon} className="h-4 w-4" /> : undefined}
      className={flipClass({ variant, size, className })}
    >
      <Link {...props}>{children}</Link>
    </FlipButton>
  );
}
