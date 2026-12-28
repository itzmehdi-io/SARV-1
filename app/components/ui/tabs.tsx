"use client";

import * as React from "react";
import { cn } from "./cn";

type Ctx = {
  value: string;
  setValue: (v: string) => void;
  variant: "segmented" | "underline";
  id: string;
  /** Panel values mounted through `TabsContent`; only those get aria-controls. */
  panels: ReadonlySet<string>;
  registerPanel: (value: string) => void;
};
const TabsCtx = React.createContext<Ctx | null>(null);

export interface TabsProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  variant?: "segmented" | "underline";
  className?: string;
  children: React.ReactNode;
}

/** تب‌ها (adapted from vibefarsi.ir/components/tabs).
 *  In RTL the first tab is on the right; ArrowLeft moves to the next tab. */
export function Tabs({
  value,
  defaultValue = "",
  onValueChange,
  variant = "segmented",
  className,
  children,
}: TabsProps) {
  const [internal, setInternal] = React.useState(defaultValue);
  const id = React.useId();
  const [panels, setPanels] = React.useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const registerPanel = React.useCallback((panelValue: string) => {
    setPanels((previous) => {
      if (previous.has(panelValue)) return previous;
      const next = new Set(previous);
      next.add(panelValue);
      return next;
    });
  }, []);
  const v = value ?? internal;
  const setValue = (next: string) => {
    if (value === undefined) setInternal(next);
    onValueChange?.(next);
  };
  return (
    <TabsCtx.Provider
      value={{ value: v, setValue, variant, id, panels, registerPanel }}
    >
      <div className={className}>{children}</div>
    </TabsCtx.Provider>
  );
}

export function TabsList({
  className,
  children,
  fill = false,
  "aria-label": label,
}: {
  className?: string;
  children: React.ReactNode;
  fill?: boolean;
  "aria-label"?: string;
}) {
  const ctx = React.useContext(TabsCtx)!;
  const list = React.useRef<HTMLDivElement>(null);
  const [pill, setPill] = React.useState<{ x: number; w: number } | null>(null);

  const measure = React.useCallback(() => {
    if (ctx.variant !== "segmented") {
      setPill(null);
      return;
    }
    const root = list.current;
    const el = root?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!root || !el) return setPill(null);
    setPill({ x: el.offsetLeft, w: el.offsetWidth });
  }, [ctx.variant, ctx.value]);

  React.useLayoutEffect(measure, [measure, children]);
  React.useEffect(() => {
    const root = list.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(root);
    return () => ro.disconnect();
  }, [measure]);

  return (
    <div
      ref={list}
      role="tablist"
      aria-label={label}
      onKeyDown={(e) => {
        const tabs = Array.from(
          e.currentTarget.querySelectorAll<HTMLElement>("[role=tab]"),
        );
        const i = tabs.indexOf(document.activeElement as HTMLElement);
        const dir = e.key === "ArrowLeft" ? 1 : e.key === "ArrowRight" ? -1 : 0;
        if (!dir || i < 0) return;
        e.preventDefault();
        const next = tabs[(i + dir + tabs.length) % tabs.length];
        next.focus();
        next.click();
      }}
      className={cn(
        "relative isolate",
        ctx.variant === "segmented"
          ? cn(
              "rounded-xl border border-ink-200 bg-ink-100 p-0.5",
              fill ? "flex w-full" : "inline-flex",
            )
          : cn("flex gap-1 border-b border-ink-200", fill && "w-full"),
        className,
      )}
    >
      {ctx.variant === "segmented" && pill ? (
        <span
          aria-hidden
          className="absolute inset-y-0.5 -z-10 rounded-[10px] bg-brand-700 shadow-sm ring-1 ring-brand-700 transition-[transform,width] duration-200 ease-out motion-reduce:transition-none"
          style={{
            width: pill.w,
            left: 0,
            transform: `translateX(${pill.x}px)`,
          }}
        />
      ) : null}
      {children}
    </div>
  );
}

export function TabsTrigger({
  value,
  className,
  children,
  disabled,
}: {
  value: string;
  className?: string;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  const ctx = React.useContext(TabsCtx)!;
  const active = ctx.value === value;
  return (
    <button
      type="button"
      role="tab"
      disabled={disabled}
      id={`${ctx.id}-tab-${value}`}
      aria-selected={active}
      aria-controls={
        ctx.panels.has(value) ? `${ctx.id}-panel-${value}` : undefined
      }
      tabIndex={active ? 0 : -1}
      onClick={() => ctx.setValue(value)}
      className={cn(
        "relative z-10 cursor-pointer text-sm transition-colors duration-200 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cypress-600 disabled:pointer-events-none disabled:opacity-50",
        ctx.variant === "segmented"
          ? cn(
              "rounded-[10px] px-3 py-1.5",
              active
                ? "font-bold text-white"
                : "text-ink-500 hover:text-brand-700",
            )
          : cn(
              "-mb-px border-b-2 px-3 py-2",
              active
                ? "border-brand-700 font-bold text-brand-800"
                : "border-transparent text-ink-500 hover:text-ink-800",
            ),
        className,
      )}
    >
      {children}
    </button>
  );
}

export function TabsContent({
  value,
  className,
  children,
}: {
  value: string;
  className?: string;
  children: React.ReactNode;
}) {
  const ctx = React.useContext(TabsCtx)!;
  const { registerPanel } = ctx;
  React.useEffect(() => {
    registerPanel(value);
  }, [registerPanel, value]);
  if (ctx.value !== value) return null;
  return (
    <div
      role="tabpanel"
      id={`${ctx.id}-panel-${value}`}
      aria-labelledby={`${ctx.id}-tab-${value}`}
      className={cn("mt-3", className)}
    >
      {children}
    </div>
  );
}
