import { useNavigation } from "react-router";
import { FillButton } from "./animations/fill-button";
import { cn } from "./ui/cn";
import { Icon } from "./icons";

/**
 * Single place that POSTs to `/logout`, so every surface (portal header, user
 * menu, post-registration screens) ends the session the same way.
 *
 * The form works without JavaScript as well; the navigation state only adds a
 * disabled/busy look while the request is in flight. The button uses the
 * FillButton animation with a red flood on hover/focus.
 */
export function LogoutButton({
  className,
  buttonClassName,
  label = "خروج از حساب کاربری",
  showLabel = true,
  hideLabelOnMobile = false,
}: {
  className?: string;
  buttonClassName?: string;
  label?: string;
  showLabel?: boolean;
  /** Keeps the icon-only form in narrow headers where the label would not fit. */
  hideLabelOnMobile?: boolean;
}) {
  const navigation = useNavigation();
  const busy = navigation.state === "submitting";
  // A caller that supplies its own classes owns the whole look (e.g. the menu
  // item), so the default button chrome is not layered underneath it.
  const classes =
    buttonClassName ??
    "inline-flex h-9 min-h-11 items-center gap-1.5 rounded-[10px] border border-ink-300 bg-card px-2.5 text-[0.6875rem] font-semibold text-ink-700 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 disabled:pointer-events-none disabled:opacity-60 sm:min-h-0 sm:px-3";

  return (
    <form
      method="post"
      action="/logout"
      className={cn("shrink-0", className)}
      data-tour-id="header-logout"
    >
      <FillButton
        type="submit"
        unstyled
        disabled={busy}
        aria-label={label}
        title={label}
        className={cn(
          "relative isolate overflow-hidden disabled:pointer-events-none disabled:opacity-60",
          classes,
        )}
        fillClassName="bg-danger-600"
        activeTextClassName="text-white"
      >
        <Icon name="logout" className="h-4 w-4 shrink-0" />
        {showLabel ? (
          <span className={cn("truncate", hideLabelOnMobile && "hidden sm:inline")}>
            {label}
          </span>
        ) : null}
      </FillButton>
    </form>
  );
}
