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
    "border border-ink-300 bg-white text-ink-700 hover:border-brand-400 hover:bg-brand-50 hover:text-brand-700",
  ghost: "text-ink-600 hover:bg-ink-100 hover:text-ink-900",
  danger: "bg-danger-700 text-white hover:bg-danger-800 active:bg-danger-900",
  success:
    "bg-success-700 text-white hover:bg-success-800 active:bg-success-900",
  dark: "bg-brand-800 text-white hover:bg-brand-900",
};

/**
 * The same colours as `variantClasses`, each marked important so they win over
 * whichever FlipButton variant sits underneath. Every value here goes through a
 * token that flips with `.dark`, so a forced colour can never end up light-on-
 * light (or dark-on-dark) once the theme changes — `bg-white!` would, because
 * it bypasses the project's `.dark .bg-white` override.
 */
const flipVariantClasses: Record<Variant, string> = {
  primary:
    "bg-brand-700! text-white! hover:bg-brand-800! active:bg-brand-900!",
  secondary:
    "bg-accent! text-accent-foreground! ring-1! ring-inset! ring-border! hover:bg-accent/70!",
  outline:
    "border! border-border! bg-background! text-foreground! hover:border-primary/40! hover:bg-accent! hover:text-accent-foreground!",
  ghost: "text-ink-600! hover:bg-ink-100! hover:text-ink-900!",
  danger:
    "bg-danger-700! text-white! hover:bg-danger-800! active:bg-danger-900!",
  success:
    "bg-success-700! text-white! hover:bg-success-800! active:bg-success-900!",
  dark: "bg-brand-800! text-white! hover:bg-brand-900!",
};

/** Radius lives in `buttonClass` now: every button is a pill. */
const sizeClasses: Record<Size, string> = {
  xs: "h-8 gap-1 px-2.5 text-xs",
  sm: "h-9 gap-1.5 px-3 text-xs",
  md: "h-11 gap-2 px-4 text-sm",
  lg: "h-12 gap-2 px-6 text-base",
};

/** FlipButton owns its own geometry, so the original height/padding/type are
 *  re-imposed with `!` to keep layouts byte-for-byte where they were. */
const flipSizeClasses: Record<Size, string> = {
  xs: "h-8! gap-1! px-2.5! text-xs!",
  sm: "h-9! gap-1.5! px-3! text-xs!",
  md: "h-11! gap-2! px-4! text-sm!",
  lg: "h-12! gap-2! px-6! text-base!",
};

export function buttonClass(options?: {
  variant?: Variant;
  size?: Size;
  className?: string;
}): string {
  return cn(
    "inline-flex select-none items-center justify-center rounded-full font-semibold transition-colors duration-150 focus-visible:ring-4 focus-visible:ring-brand-500/20 disabled:pointer-events-none disabled:opacity-50",
    // Small controls keep a comfortable touch target on phones; the explicit
    // height sizes take over again from the `sm` breakpoint upwards.
    "min-h-11 sm:min-h-0",
    "active:scale-[0.98]",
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
    "font-semibold!",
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
