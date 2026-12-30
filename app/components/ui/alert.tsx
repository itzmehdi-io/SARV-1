import { useEffect, useState, type ReactNode } from "react";
import { Icon, type IconName } from "../icons";
import { cn } from "./cn";

export function Alert({
  tone = "info",
  title,
  children,
  className,
  action,
  dismissible = false,
  storageKey,
  onDismiss,
}: {
  tone?: "info" | "success" | "warning" | "error";
  title?: string;
  children?: ReactNode;
  className?: string;
  /** Optional control rendered at the end and vertically centered. */
  action?: ReactNode;
  dismissible?: boolean;
  storageKey?: string;
  onDismiss?: () => void;
}) {
  const map = {
    info: "border-info-200 bg-info-50 text-info-800",
    success: "border-success-200 bg-success-50 text-success-800",
    warning: "border-warning-200 bg-warning-50 text-warning-800",
    error: "border-danger-200 bg-danger-50 text-danger-800",
  } as const;
  const icons: Record<keyof typeof map, IconName> = {
    info: "info",
    success: "check-circle",
    warning: "warning",
    error: "warning",
  };
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    if (!storageKey) return;
    try {
      if (
        window.sessionStorage.getItem(`alert-dismissed:${storageKey}`) === "1"
      ) {
        setHidden(true);
      }
    } catch {
      // storage can be unavailable in private mode
    }
  }, [storageKey]);

  if (hidden) return null;

  // Feedback stays where the user is looking. Errors used to be redirected into
  // a corner toast, which hid validation messages inside dialogs and forms.
  return (
    <div
      className={cn(
        "flex flex-wrap items-start gap-x-2.5 gap-y-2 rounded-2xl border px-4 py-3 text-xs leading-6",
        map[tone],
        className,
      )}
      role={tone === "error" ? "alert" : "status"}
    >
      <div className="min-w-0 flex-1">
        <Icon
          name={icons[tone]}
          className="float-start me-1.5 mt-1 h-4 w-4"
        />
        {title ? <p className="font-bold">{title}</p> : null}
        {children}
      </div>
      {action ? (
        <div className="w-full sm:w-auto sm:shrink-0 sm:self-center">
          {action}
        </div>
      ) : null}
      {dismissible ? (
        <button
          type="button"
          onClick={() => {
            if (storageKey) {
              try {
                window.sessionStorage.setItem(
                  `alert-dismissed:${storageKey}`,
                  "1",
                );
              } catch {
                // ignore storage failures
              }
            }
            setHidden(true);
            onDismiss?.();
          }}
          className="shrink-0 rounded-md px-2 py-0.5 text-[0.6875rem] font-bold text-current/70 transition-colors hover:bg-ink-950/5 hover:text-current"
          aria-label="بستن پیام"
        >
          بستن
        </button>
      ) : null}
    </div>
  );
}
