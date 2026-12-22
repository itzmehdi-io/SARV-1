import jalaali from "jalaali-js";

const { jalaaliMonthLength, toGregorian, toJalaali } = jalaali;
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent } from "react";
import {
  formatJalali,
  formatJalaliMonth,
  PERSIAN_WEEKDAYS,
  parseDateString,
  todayLocalDate,
} from "~/shared/date";
import { toPersianDigits } from "~/shared/persian";
import { cn } from "./ui";
import { Icon } from "./icons";
import {
  Portal,
  useDismissable,
  useFloatingPosition,
} from "./ui/overlay";
import { useMorphPanelIn } from "./animations/morph";

const WEEKDAY_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export function JalaliDatePicker({
  value,
  onChange,
  name,
  placeholder = "انتخاب تاریخ",
  clearable = false,
  className,
  triggerClassName,
  today,
}: {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  clearable?: boolean;
  className?: string;
  triggerClassName?: string;
  today?: string;
}) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();

  const todayValue =
    today ?? todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const base = value || todayValue;

  const [view, setView] = useState(() => {
    const { gy, gm, gd } = parseDateString(base);
    const j = toJalaali(gy, gm, gd);
    return { jy: j.jy, jm: j.jm };
  });

  useEffect(() => {
    if (!open) return;
    const { gy, gm, gd } = parseDateString(base);
    const j = toJalaali(gy, gm, gd);
    setView({ jy: j.jy, jm: j.jm });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const close = useCallback(() => setOpen(false), []);
  const closeAndRestoreFocus = useCallback(() => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  }, []);
  useDismissable({
    open,
    onClose: close,
    triggerRef,
    floatingRef: popoverRef,
  });

  // Move focus into the calendar when it opens so keyboard users land on the
  // selected day (or today) instead of staying on the trigger while the
  // dialog is open behind it.
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => {
      const panel = popoverRef.current;
      if (!panel) return;
      const target =
        panel.querySelector<HTMLElement>('[data-day][aria-pressed="true"]') ??
        panel.querySelector<HTMLElement>('[data-day][aria-current="date"]') ??
        panel.querySelector<HTMLElement>("[data-day]");
      (target ?? panel).focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  // Keep Tab inside the non-modal calendar popover; Escape is handled by
  // `useDismissable`, which also returns focus to the trigger.
  function onPopoverKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key !== "Tab") return;
    const panel = popoverRef.current;
    if (!panel) return;
    const focusables = Array.from(
      panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((element) => element.getClientRects().length > 0);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement as HTMLElement | null;
    const inside = Boolean(active && panel.contains(active));
    if (event.shiftKey) {
      if (!inside || active === first || active === panel) {
        event.preventDefault();
        last.focus();
      }
    } else if (!inside || active === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Fixed-position portal: never clipped by scrolling modals or cards.
  const position = useFloatingPosition({
    open,
    triggerRef,
    floatingRef: popoverRef,
    offset: 8,
    align: "start",
    minWidth: 304,
    estimatedHeight: 356,
  });
  // Same entrance as the header dropdown and the row action menus.
  useMorphPanelIn({
    open,
    enabled: Boolean(position),
    panelRef: popoverRef,
    triggerRef,
  });

  const days = useMemo(() => {
    const length = jalaaliMonthLength(view.jy, view.jm);
    const first = toGregorian(view.jy, view.jm, 1);
    const dow = new Date(Date.UTC(first.gy, first.gm - 1, first.gd)).getUTCDay();
    const offset = (dow + 1) % 7;
    return { length, offset };
  }, [view]);

  const selected = useMemo(() => {
    if (!value) return null;
    try {
      const { gy, gm, gd } = parseDateString(value);
      const j = toJalaali(gy, gm, gd);
      return { jy: j.jy, jm: j.jm, jd: j.jd };
    } catch {
      return null;
    }
  }, [value]);

  const todayJ = useMemo(() => {
    const { gy, gm, gd } = parseDateString(todayValue);
    return toJalaali(gy, gm, gd);
  }, [todayValue]);

  function prevMonth() {
    setView((current) =>
      current.jm === 1
        ? { jy: current.jy - 1, jm: 12 }
        : { jy: current.jy, jm: current.jm - 1 },
    );
  }

  function nextMonth() {
    setView((current) =>
      current.jm === 12
        ? { jy: current.jy + 1, jm: 1 }
        : { jy: current.jy, jm: current.jm + 1 },
    );
  }

  function selectDay(day: number) {
    const g = toGregorian(view.jy, view.jm, day);
    const dateString = `${g.gy}-${String(g.gm).padStart(2, "0")}-${String(g.gd).padStart(2, "0")}`;
    onChange(dateString);
    closeAndRestoreFocus();
  }

  const navButton =
    "inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-ink-100 hover:text-ink-900";

  return (
    <div className={cn("relative", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={cn(
          "flex w-full items-center justify-between gap-2 rounded-[10px] border bg-card px-3.5 py-2.5 text-sm text-ink-900 transition-colors focus:outline-none focus:ring-4 focus:ring-brand-500/15",
          open
            ? "border-brand-500 ring-4 ring-brand-500/15"
            : "border-ink-300 hover:border-ink-400",
          triggerClassName,
        )}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
      >
        <span
          className={cn(
            "flex min-w-0 items-center gap-2 whitespace-nowrap",
            !value && "text-ink-500",
          )}
        >
          <Icon
            name="calendar"
            className="h-4 w-4 shrink-0 text-ink-500 max-sm:h-3.5 max-sm:w-3.5"
          />
          {value ? formatJalali(value, "numeric") : placeholder}
        </span>
        <Icon
          name="chevron-down"
          className={cn(
            "h-4 w-4 shrink-0 text-ink-500 transition-transform max-sm:h-3.5 max-sm:w-3.5",
            open && "rotate-180",
          )}
        />
      </button>

      {open ? (
        <Portal>
          <div
            ref={popoverRef}
            id={popoverId}
            dir="rtl"
            role="dialog"
            aria-label="انتخاب تاریخ"
            tabIndex={-1}
            onKeyDown={onPopoverKeyDown}
            style={position ?? { position: "fixed", top: -9999, left: -9999 }}
            className="z-popover w-[304px] max-w-[calc(100vw-16px)] rounded-xl border border-ink-200 bg-popover p-3 text-popover-foreground shadow-pop outline-none"
          >
            <div className="mb-2 flex items-center justify-between gap-1">
              <button
                type="button"
                onClick={() =>
                  setView((current) => ({ jy: current.jy - 1, jm: current.jm }))
                }
                className={navButton}
                aria-label="سال قبل"
              >
                <span className="text-xs font-bold">«</span>
              </button>
              <button
                type="button"
                onClick={prevMonth}
                className={navButton}
                aria-label="ماه قبل"
              >
                <Icon name="chevron-right" className="h-4 w-4" />
              </button>
              <span className="flex-1 text-center text-sm font-bold text-ink-900">
                {formatJalaliMonth(view.jy, view.jm)}
              </span>
              <button
                type="button"
                onClick={nextMonth}
                className={navButton}
                aria-label="ماه بعد"
              >
                <Icon name="chevron-left" className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() =>
                  setView((current) => ({ jy: current.jy + 1, jm: current.jm }))
                }
                className={navButton}
                aria-label="سال بعد"
              >
                <span className="text-xs font-bold">»</span>
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center">
              {WEEKDAY_SHORT.map((day, index) => (
                <span
                  key={`${day}-${index}`}
                  className="py-1 text-[0.6875rem] font-semibold text-ink-500"
                  title={PERSIAN_WEEKDAYS[index]}
                  aria-label={PERSIAN_WEEKDAYS[index]}
                >
                  <span aria-hidden="true">{day}</span>
                </span>
              ))}
              {Array.from({ length: days.offset }).map((_, index) => (
                <span key={`empty-${index}`} />
              ))}
              {Array.from({ length: days.length }).map((_, index) => {
                const day = index + 1;
                const isSelected =
                  selected &&
                  selected.jy === view.jy &&
                  selected.jm === view.jm &&
                  selected.jd === day;
                const isToday =
                  todayJ.jy === view.jy &&
                  todayJ.jm === view.jm &&
                  todayJ.jd === day;
                const g = toGregorian(view.jy, view.jm, day);
                const dateString = `${String(g.gy).padStart(4, "0")}-${String(g.gm).padStart(2, "0")}-${String(g.gd).padStart(2, "0")}`;
                return (
                  <button
                    key={day}
                    type="button"
                    data-day={day}
                    onClick={() => selectDay(day)}
                    aria-label={formatJalali(dateString, "weekday")}
                    aria-pressed={isSelected || undefined}
                    aria-current={isToday ? "date" : undefined}
                    className={cn(
                      "flex h-8 items-center justify-center rounded-lg text-xs font-semibold transition-colors",
                      isSelected
                        ? "bg-brand-700 text-white"
                        : isToday
                          ? "bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200"
                          : "text-ink-700 hover:bg-ink-100",
                    )}
                  >
                    {toPersianDigits(day)}
                  </button>
                );
              })}
            </div>

            <div className="mt-2 flex items-center justify-between border-t border-ink-100 pt-2">
              <button
                type="button"
                onClick={() => {
                  onChange(todayValue);
                  closeAndRestoreFocus();
                }}
                className="rounded-lg px-2 py-1 text-[0.6875rem] font-bold text-brand-700 transition-colors hover:bg-brand-50"
              >
                امروز
              </button>
              {clearable ? (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    closeAndRestoreFocus();
                  }}
                  className="rounded-lg px-2 py-1 text-[0.6875rem] font-medium text-ink-500 transition-colors hover:bg-ink-100"
                >
                  پاک کردن
                </button>
              ) : null}
            </div>
          </div>
        </Portal>
      ) : null}
    </div>
  );
}
