import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Link, type LinkProps } from "react-router";
import { Icon, type IconName } from "../icons";
import { RippleButton } from "../animations/ripple-button";
import { FillButton } from "../animations/fill-button";
import type { Size, Variant } from "./button-styles";

export { buttonClass } from "./button-styles";
export type { Variant, Size } from "./button-styles";

/**
 * Primary action button: the ripple-button animation (a ring expands from the
 * click point) on top of the shared control geometry and colour tokens.
 */
export const Button = forwardRef<
  HTMLButtonElement,
  ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant;
    size?: Size;
    loading?: boolean;
    icon?: IconName;
  }
>(function Button(
  { variant = "primary", size = "md", icon, children, type, ...props },
  ref,
) {
  return (
    <RippleButton
      ref={ref}
      // A bare <button> inside a form submits by default, so keep that
      // behaviour; an explicit type always wins.
      type={type ?? "submit"}
      variant={variant}
      size={size}
      icon={icon}
      {...props}
    >
      {children}
    </RippleButton>
  );
});

/**
 * Navigation action: the fill-button animation (a circle of colour floods the
 * control from the pointer position) on top of the same control geometry and
 * colour tokens.
 */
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
    <FillButton asChild variant={variant} size={size} className={className}>
      <Link {...props}>
        {icon ? <Icon name={icon} className="h-4 w-4" /> : null}
        {children}
      </Link>
    </FillButton>
  );
}
