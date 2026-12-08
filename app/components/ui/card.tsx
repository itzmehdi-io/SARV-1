import type { HTMLAttributes, ReactNode } from "react";
import { Icon, type IconName } from "../icons";
import type { Tone } from "./badge";
import { cn } from "./cn";

export function Card({
  className,
  children,
  ...rest
}: {
  className?: string;
  children: ReactNode;
} & HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-ink-200 bg-white shadow-sm shadow-ink-900/[0.04]",
        className,
      )}
      {...rest}
    >
      {children}
    </div>
  );
}

export function CardHeader({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  icon?: IconName;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-ink-100 px-4 py-4 sm:px-5">
      <div className="flex items-start gap-3">
        {icon ? (
          <span className="mt-0.5 flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-100">
            <Icon name={icon} className="h-4.5 w-4.5" />
          </span>
        ) : null}
        <div>
          <h2 className="text-sm font-bold text-ink-900 sm:text-base">{title}</h2>
          {description ? (
            <p className="mt-1 text-xs leading-5 text-ink-500">{description}</p>
          ) : null}
        </div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  tone = "brand",
  icon,
  valueTitle,
}: {
  label: string;
  value: ReactNode;
  hint?: string;
  tone?: Tone;
  icon?: IconName;
  valueTitle?: string;
}) {
  const iconTones: Record<Tone, string> = {
    brand: "bg-brand-50 text-brand-700 ring-brand-100",
    green: "bg-success-50 text-success-700 ring-success-100",
    amber: "bg-warning-50 text-warning-700 ring-warning-100",
    red: "bg-danger-50 text-danger-700 ring-danger-100",
    slate: "bg-ink-100 text-ink-600 ring-ink-200",
    sky: "bg-info-50 text-info-700 ring-info-100",
  };
  return (
    <div className="relative rounded-2xl border border-ink-200 bg-white p-4 shadow-sm shadow-ink-900/[0.03]">
      <div className="flex items-center gap-3">
        {icon ? (
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset sm:h-10 sm:w-10",
              iconTones[tone],
            )}
          >
            <Icon name={icon} className="h-4.5 w-4.5 sm:h-5 sm:w-5" />
          </span>
        ) : null}
        <div className="min-w-0">
          <p className="text-[11px] font-medium leading-4 text-ink-500">{label}</p>
          <p
            title={valueTitle}
            className="mt-0.5 text-lg font-extrabold leading-7 tracking-tight text-ink-900 tabular"
          >
            {value}
          </p>
          {hint ? (
            <p className="mt-1 text-[11px] font-medium leading-4 text-ink-500">
              {hint}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
