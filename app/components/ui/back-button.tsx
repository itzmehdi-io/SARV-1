import { useLocation, useNavigate } from "react-router";
import { Icon } from "../icons";
import { cn } from "./cn";

/**
 * Icon-only back control. It returns to the exact previous in-app entry when
 * there is one (preserving filters, seats, etc.) and otherwise falls back to
 * the page's canonical parent. The label lives in aria-label/title only.
 */
export function BackButton({
  fallback,
  label = "بازگشت",
  className,
}: {
  /** Route used when the page was opened directly with no history entry. */
  fallback: string;
  label?: string;
  className?: string;
}) {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <button
      type="button"
      onClick={() => {
        const hasInAppHistory =
          location.key !== "default" && window.history.length > 1;
        if (hasInAppHistory) navigate(-1);
        else navigate(fallback, { replace: true });
      }}
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-ink-300 bg-card text-ink-700 shadow-card transition-colors hover:border-brand-300 hover:bg-ink-50 hover:text-brand-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 sm:h-9 sm:w-9",
        className,
      )}
    >
      <Icon name="chevron-right" className="h-4 w-4" />
    </button>
  );
}
