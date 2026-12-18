import { useState } from "react";
import { Icon } from "~/components/icons";
import { cn } from "~/components/ui";

export function PasswordReveal({
  password,
  className,
}: {
  password: string | null;
  className?: string;
}) {
  const [show, setShow] = useState(false);
  const value = password ?? "—";

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        dir="ltr"
        aria-hidden={!show && Boolean(password)}
        className={cn(
          "inline-flex min-w-14 items-center justify-center rounded-lg border border-ink-200 bg-ink-50 px-2 py-1 font-mono text-xs font-bold tracking-wider text-ink-800 tabular transition",
          !show && password ? "select-none blur-[5px]" : "",
        )}
      >
        {value}
      </span>
      {password ? (
        <button
          type="button"
          onClick={() => setShow((current) => !current)}
          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-ink-100 hover:text-brand-700"
          aria-label={show ? "پنهان کردن رمز" : "نمایش رمز"}
          aria-pressed={show}
          title={show ? "پنهان کردن رمز" : "نمایش رمز"}
        >
          <Icon name={show ? "eye-off" : "eye"} className="h-4 w-4" />
        </button>
      ) : null}
    </span>
  );
}
