import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";
import { Spinner } from "./states";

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

const sizeClasses: Record<Size, string> = {
  xs: "h-8 gap-1 rounded-lg px-2.5 text-xs",
  sm: "h-9 gap-1.5 rounded-lg px-3 text-xs",
  md: "h-11 gap-2 rounded-lg px-4 text-sm",
  lg: "h-12 gap-2 rounded-xl px-6 text-base",
};

export function buttonClass(options?: {
  variant?: Variant;
  size?: Size;
  className?: string;
}): string {
  return cn(
    "inline-flex select-none items-center justify-center font-semibold transition-colors duration-150 focus-visible:ring-4 focus-visible:ring-brand-500/20 disabled:pointer-events-none disabled:opacity-50",
    // Small controls keep a comfortable touch target on phones; the explicit
    // height sizes take over again from the `sm` breakpoint upwards.
    "min-h-11 sm:min-h-0",
    variantClasses[options?.variant ?? "primary"],
    sizeClasses[options?.size ?? "md"],
    options?.className,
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
    ...props
  },
  ref,
) {
  return (
    <button
      ref={ref}
      className={buttonClass({ variant, size, className })}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? (
        <Spinner className="h-4 w-4" />
      ) : icon ? (
        <Icon name={icon} className="h-4 w-4" />
      ) : null}
      {children}
    </button>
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
    <Link className={buttonClass({ variant, size, className })} {...props}>
      {icon ? <Icon name={icon} className="h-4 w-4" /> : null}
      {children}
    </Link>
  );
}
