import jalaali from "jalaali-js";

const { jalaaliMonthLength, toGregorian, toJalaali } = jalaali;
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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

const WEEKDAY_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

export function JalaliDatePicker({
  value,
  onChange,
  name,
  placeholder = "انتخاب تاریخ",
  clearable = false,
  className,
  today,
}: {
  value: string;
  onChange: (value: string) => void;
  name?: string;
  placeholder?: string;
  clearable?: boolean;
  className?: string;
  today?: string;
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<{
    top: number;
    left: number;
    width: number;
  } | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const todayValue = today ?? todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone);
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

  // The calendar is rendered in a portal with fixed positioning so that it is
  // never clipped by a scrolling modal or hidden behind other elements.
  useEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const trigger = containerRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const width = Math.min(320, window.innerWidth - 16);
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      const estimatedHeight = 360;
      let top = rect.bottom + 8;
      if (top + estimatedHeight > window.innerHeight - 8) {
        const above = rect.top - estimatedHeight - 8;
        top =
          above >= 8
            ? above
            : Math.max(8, window.innerHeight - estimatedHeight - 8);
      }
      setPosition({ top, left, width });
    };
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node;
      if (
        !containerRef.current?.contains(target) &&
        !popoverRef.current?.contains(target)
      ) {
        setOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("touchstart", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("touchstart", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const days = useMemo(() => {
    const length = jalaaliMonthLength(view.jy, view.jm);
    const first = toGregorian(view.jy, view.jm, 1);
    const dow =
      new Date(Date.UTC(first.gy, first.gm - 1, first.gd)).getUTCDay();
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
    setOpen(false);
  }

  return (
    <div ref={containerRef} className={cn("relative", className)}>
      {name ? <input type="hidden" name={name} value={value} /> : null}
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        className="flex w-full items-center justify-between gap-2 rounded-xl border border-ink-300 bg-white px-3.5 py-2.5 text-sm text-ink-900 transition hover:border-brand-400 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        <span className={cn("flex items-center gap-2", !value && "text-ink-400")}>
          <Icon name="calendar" className="h-4 w-4 text-ink-400" />
          {value ? formatJalali(value, "numeric") : placeholder}
        </span>
        <Icon
          name="chevron-down"
          className={cn("h-4 w-4 text-ink-400 transition", open && "rotate-180")}
        />
      </button>

      {open && position && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={popoverRef}
              dir="rtl"
              style={{
                position: "fixed",
                top: position.top,
                left: position.left,
                width: position.width,
              }}
              className="fade-in z-[90] rounded-2xl border border-ink-200 bg-white p-3 shadow-2xl"
            >
          <div className="mb-2 flex items-center justify-between gap-1">
            <button
              type="button"
              onClick={() =>
                setView((current) => ({ jy: current.jy - 1, jm: current.jm }))
              }
              className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"
              aria-label="سال قبل"
            >
              <span className="text-xs font-bold">«</span>
            </button>
            <button
              type="button"
              onClick={prevMonth}
              className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"
              aria-label="ماه قبل"
            >
              <Icon name="chevron-right" className="h-4 w-4" />
            </button>
            <span className="flex-1 text-center text-sm font-bold text-ink-800">
              {formatJalaliMonth(view.jy, view.jm)}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"
              aria-label="ماه بعد"
            >
              <Icon name="chevron-left" className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() =>
                setView((current) => ({ jy: current.jy + 1, jm: current.jm }))
              }
              className="rounded-lg p-1.5 text-ink-500 hover:bg-ink-100"
              aria-label="سال بعد"
            >
              <span className="text-xs font-bold">»</span>
            </button>
          </div>

          <div className="grid grid-cols-7 gap-1 text-center">
            {WEEKDAY_SHORT.map((day, index) => (
              <span
                key={`${day}-${index}`}
                className="py-1 text-[10px] font-bold text-ink-400"
                title={PERSIAN_WEEKDAYS[index]}
              >
                {day}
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
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => selectDay(day)}
                  className={cn(
                    "flex h-8 items-center justify-center rounded-lg text-xs font-semibold transition",
                    isSelected
                      ? "bg-brand-700 text-white shadow-sm"
                      : isToday
                        ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200"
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
                setOpen(false);
              }}
              className="rounded-lg px-2 py-1 text-[11px] font-bold text-brand-700 hover:bg-brand-50"
            >
              امروز
            </button>
            {clearable ? (
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="rounded-lg px-2 py-1 text-[11px] font-medium text-ink-500 hover:bg-ink-100"
              >
                پاک کردن
              </button>
            ) : null}
          </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
