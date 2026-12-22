"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { Icon } from "~/components/icons";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "~/components/ui/cn";

export type FabMorphItem = {
  label: string;
  icon?: ReactNode;
  onSelect?: () => void;
  active?: boolean;
  badge?: number;
};

/**
 * دکمه‌ی شناور بازشونده. The round + button grows into the menu itself —
 * width, height and corner radius tween — while the plus turns into an × and
 * the items slide in one after another. It is pinned to the inline-end corner,
 * so in RTL it sits bottom-left and opens up and to the right. Outside click
 * and Escape close it.
 */
export function FabMorph({
  items,
  open: openProp,
  onOpenChange,
  width = 200,
  className,
  menuLabel = "منوی سریع",
}: {
  items: FabMorphItem[];
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Open panel width in px. Height follows the items. */
  width?: number;
  className?: string;
  menuLabel?: string;
}) {
  const [inner, setInner] = useState(false);
  const open = openProp ?? inner;
  const setOpen = useCallback(
    (value: boolean) => {
      setInner(value);
      onOpenChange?.(value);
    },
    [onOpenChange],
  );
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const height = 16 + items.length * 38 + 44;

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    };
    document.addEventListener("pointerdown", onDoc, true);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDoc, true);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open, setOpen]);

  // Opening moves focus to the first action so keyboard users land inside.
  useEffect(() => {
    if (!open) return;
    const raf = window.requestAnimationFrame(() => {
      root.current
        ?.querySelector<HTMLElement>('[role="menuitem"]')
        ?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  const bouncy = "cubic-bezier(0.34,1.3,0.64,1)";
  const calm = "cubic-bezier(0.22,1,0.36,1)";
  const box = open ? `300ms ${bouncy}` : `220ms ${calm}`;
  const panelStyle: CSSProperties = {
    width: open ? width : 44,
    height: open ? height : 44,
    borderRadius: open ? 16 : 22,
    transition: `width ${box}, height ${box}, border-radius ${box}`,
  };

  return (
    // The anchor is sized to the open footprint so the panel grows out of a
    // fixed corner. The transparent footprint never blocks the page.
    <div
      ref={root}
      className={cn(
        "pointer-events-none relative ltr:[--sx:12px] rtl:[--sx:-12px]",
        className,
      )}
      style={{ width, height }}
    >
      <div
        className="pointer-events-auto absolute bottom-0 end-0 overflow-hidden bg-brand-700 text-white shadow-pop"
        style={panelStyle}
      >
        <ul
          role={open ? "menu" : undefined}
          aria-label={open ? menuLabel : undefined}
          className="absolute inset-x-0 top-0 flex flex-col gap-0.5 p-2"
          style={{ width }}
        >
          {items.map((item, index) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                tabIndex={open ? 0 : -1}
                aria-current={item.active ? "page" : undefined}
                onClick={() => {
                  item.onSelect?.();
                  setOpen(false);
                }}
                className={cn(
                  "flex h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-start text-[0.8125rem] font-semibold outline-none transition-colors hover:bg-white/15 focus-visible:bg-white/20",
                  item.active && "bg-white/15",
                )}
                style={{
                  opacity: open ? 1 : 0,
                  transform: open ? "translateX(0)" : "translateX(var(--sx))",
                  pointerEvents: open ? "auto" : "none",
                  transition: `opacity 180ms ease-out, transform 240ms ${calm}`,
                  transitionDelay: open ? `${60 + index * 40}ms` : "0ms",
                }}
              >
                {item.icon ? (
                  <span className="flex size-4 shrink-0 items-center justify-center [&>svg]:size-4">
                    {item.icon}
                  </span>
                ) : null}
                <span className="min-w-0 flex-1 truncate">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="rounded-full bg-warning-400 px-1.5 text-[0.625rem] font-bold leading-4 text-warning-950">
                    {toPersianDigits(item.badge)}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-label={open ? "بستن منو" : "باز کردن منو"}
          onClick={() => setOpen(!open)}
          className="absolute bottom-0 end-0 grid size-11 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <Icon
            name="plus"
            className="h-5 w-5"
            style={{
              transform: open ? "rotate(135deg) scale(0.9)" : "rotate(0) scale(1)",
              transition: `transform 300ms ${calm}`,
            }}
          />
        </button>
      </div>
    </div>
  );
}
