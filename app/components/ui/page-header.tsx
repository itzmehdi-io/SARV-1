import type { ReactNode } from "react";
import { cn } from "./cn";

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  return (
    <div
      className="mb-5 flex flex-wrap items-end justify-between gap-3"
      data-tour-id="page-header"
    >
      <div className="relative ps-3.5">
        <span
          aria-hidden="true"
          className="absolute inset-y-0 start-0 w-1 rounded-full bg-brand-500"
        />
        {eyebrow ? (
          <p className="mb-1 text-[11px] font-bold text-brand-700 dark:text-brand-300">
            {eyebrow}
          </p>
        ) : null}
        <h1 className="text-lg font-extrabold tracking-tight text-ink-900 sm:text-2xl">
          {title}
        </h1>
        {description ? (
          <p className={cn("mt-1 max-w-2xl text-xs leading-6 text-ink-500 sm:text-sm")}>
            {description}
          </p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
          {actions}
        </div>
      ) : null}
    </div>
  );
}
