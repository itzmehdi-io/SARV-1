import { useNavigation } from "react-router";
import { cn } from "./ui/cn";
import { Icon } from "./icons";

/**
 * Single place that POSTs to `/logout`, so every surface (portal header, user
 * menu, post-registration screens) ends the session the same way.
 *
 * The form works without JavaScript as well; the navigation state only adds a
 * disabled/busy look while the request is in flight.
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
    "inline-flex h-9 items-center gap-1.5 rounded-lg border border-ink-200 bg-card px-2 text-[0.6875rem] font-semibold text-ink-600 transition hover:border-danger-200 hover:bg-danger-50 hover:text-danger-700 disabled:opacity-60 sm:px-2.5";

  return (
    <form
      method="post"
      action="/logout"
      className={cn("shrink-0", className)}
      data-tour-id="header-logout"
    >
      <button
        type="submit"
        disabled={busy}
        aria-label={label}
        title={label}
        className={classes}
      >
        <Icon name="logout" className="h-4 w-4 shrink-0" />
        {showLabel ? (
          <span className={cn("truncate", hideLabelOnMobile && "hidden sm:inline")}>
            {label}
          </span>
        ) : null}
      </button>
    </form>
  );
}
