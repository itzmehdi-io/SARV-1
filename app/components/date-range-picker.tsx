import jalaali from "jalaali-js";

const { jalaaliMonthLength, toGregorian, toJalaali } = jalaali;
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, RefObject } from "react";
import {
  addDaysToDateString,
  formatJalali,
  formatJalaliMonth,
  inclusiveDays,
  PERSIAN_WEEKDAYS,
  parseDateString,
  parseJalaliDateString,
  todayLocalDate,
} from "~/shared/date";
import { toAsciiDigits, toPersianDigits } from "~/shared/persian";
import { MEMBERSHIP_QUICK_DAYS } from "~/shared/constants";
import { cn, Input } from "./ui";
import { Icon } from "./icons";

const WEEKDAY_SHORT = ["ش", "ی", "د", "س", "چ", "پ", "ج"];

function jalaaliParts(date: string) {
  const { gy, gm, gd } = parseDateString(date);
  return toJalaali(gy, gm, gd);
}

type DateParts = { year: string; month: string; day: string };

const EMPTY_PARTS: DateParts = { year: "", month: "", day: "" };

/** Splits a stored date into the three Jalali input fields. */
function partsFromDate(value: string): DateParts {
  if (!value) return EMPTY_PARTS;
  const { gy, gm, gd } = parseDateString(value);
  const j = toJalaali(gy, gm, gd);
  return {
    year: String(j.jy),
    month: String(j.jm).padStart(2, "0"),
    day: String(j.jd).padStart(2, "0"),
  };
}

/** Combines the three fields into a stored date, or null while incomplete. */
function dateFromParts(parts: DateParts): string | null {
  const year = toAsciiDigits(parts.year).replace(/\D/g, "");
  const month = toAsciiDigits(parts.month).replace(/\D/g, "");
  const day = toAsciiDigits(parts.day).replace(/\D/g, "");
  if (year.length !== 4 || !month || !day) return null;
  return parseJalaliDateString(`${year}/${month}/${day}`);
}

function DatePartInput({
  value,
  placeholder,
  ariaLabel,
  maxLength,
  inputRef,
  onChange,
  onBlur,
  onKeyDown,
}: {
  value: string;
  placeholder: string;
  ariaLabel: string;
  maxLength: number;
  inputRef?: RefObject<HTMLInputElement | null>;
  onChange: (text: string) => void;
  onBlur: () => void;
  onKeyDown: (event: ReactKeyboardEvent<HTMLInputElement>) => void;
}) {
  return (
    <Input
      ref={inputRef}
      value={toPersianDigits(value)}
      onChange={(event) => onChange(event.target.value)}
      onBlur={onBlur}
      onKeyDown={onKeyDown}
      placeholder={placeholder}
      aria-label={ariaLabel}
      inputMode="numeric"
      autoComplete="off"
      maxLength={maxLength}
      dir="ltr"
      className="px-1.5 text-center text-xs tabular"
    />
  );
}

/**
 * Inline (always-open) Jalali range calendar.
 *
 * The first day the admin clicks starts a new 30-day range and is remembered
 * as the pending anchor. A second click closes the range between the two
 * picked days in either order (so choosing the end date first also works).
 */
export function DateRangePicker({
  start,
  end,
  onChange,
  today,
  quickDays = [...MEMBERSHIP_QUICK_DAYS],
}: {
  start: string;
  end: string;
  onChange: (start: string, end: string) => void;
  today?: string;
  quickDays?: number[];
}) {
  const todayValue = today ?? todayLocalDate(Intl.DateTimeFormat().resolvedOptions().timeZone);
  const anchor = start || todayValue;
  // The first click of a new selection is remembered here so the second click
  // can close the range even when the user picks the end date first.
  const [firstPick, setFirstPick] = useState<string | null>(null);
  const [view, setView] = useState(() => {
    const j = jalaaliParts(anchor);
    return { jy: j.jy, jm: j.jm };
  });
  const [startParts, setStartParts] = useState<DateParts>(() =>
    partsFromDate(start),
  );
  const [endParts, setEndParts] = useState<DateParts>(() => partsFromDate(end));
  // Mirrors of the field values so blur/auto-advance always read the latest
  // keystroke, even before React has re-rendered.
  const startPartsRef = useRef<DateParts>(startParts);
  const endPartsRef = useRef<DateParts>(endParts);
  const startYearRef = useRef<HTMLInputElement>(null);
  const startMonthRef = useRef<HTMLInputElement>(null);
  const startDayRef = useRef<HTMLInputElement>(null);
  const endYearRef = useRef<HTMLInputElement>(null);
  const endMonthRef = useRef<HTMLInputElement>(null);
  const endDayRef = useRef<HTMLInputElement>(null);
  const [dateError, setDateError] = useState<string | null>(null);

  useEffect(() => {
    // Only overwrite the fields when the value changed from somewhere else
    // (calendar click, quick range); never while the admin is typing.
    if (dateFromParts(startPartsRef.current) === start) return;
    const next = partsFromDate(start);
    startPartsRef.current = next;
    setStartParts(next);
  }, [start]);
  useEffect(() => {
    if (dateFromParts(endPartsRef.current) === end) return;
    const next = partsFromDate(end);
    endPartsRef.current = next;
    setEndParts(next);
  }, [end]);

  // A pending first click only pairs with the provisional 30-day range it
  // produced. If the range changes from anywhere else (manual date fields,
  // quick range, parent reset), drop the stale anchor so the next calendar
  // click starts a fresh selection instead of pairing with an old day.
  useEffect(() => {
    if (!firstPick) return;
    if (start === firstPick && end === addDaysToDateString(firstPick, 29)) {
      return;
    }
    setFirstPick(null);
  }, [start, end, firstPick]);

  const days = useMemo(() => {
    const length = jalaaliMonthLength(view.jy, view.jm);
    const first = toGregorian(view.jy, view.jm, 1);
    const dow = new Date(Date.UTC(first.gy, first.gm - 1, first.gd)).getUTCDay();
    return { length, offset: (dow + 1) % 7 };
  }, [view]);

  const todayJ = useMemo(() => jalaaliParts(todayValue), [todayValue]);
  const totalDays = start && end ? inclusiveDays(start, end) : 0;

  function pick(day: number) {
    const g = toGregorian(view.jy, view.jm, day);
    const picked = `${g.gy}-${String(g.gm).padStart(2, "0")}-${String(g.gd).padStart(2, "0")}`;

    if (!firstPick) {
      // First click: start a new 30-day range from the chosen day.
      setFirstPick(picked);
      onChange(picked, addDaysToDateString(picked, 29));
      return;
    }

    // Second click closes the range in either direction, so choosing the end
    // date first and then the start date also works.
    const from = picked < firstPick ? picked : firstPick;
    const to = picked < firstPick ? firstPick : picked;
    setFirstPick(null);
    onChange(from, to);
  }

  function applyQuick(daysCount: number) {
    const from = start || todayValue;
    setFirstPick(null);
    onChange(from, addDaysToDateString(from, daysCount - 1));
  }

  function applyStart(parsed: string) {
    const j = jalaaliParts(parsed);
    setView({ jy: j.jy, jm: j.jm });
    setFirstPick(null);
    const nextEnd = end && end >= parsed ? end : parsed;
    if (nextEnd !== end) {
      const next = partsFromDate(parsed);
      endPartsRef.current = next;
      setEndParts(next);
    }
    onChange(parsed, nextEnd);
  }

  function applyEnd(parsed: string) {
    const j = jalaaliParts(parsed);
    setView({ jy: j.jy, jm: j.jm });
    setFirstPick(null);
    const nextStart = start && start <= parsed ? start : parsed;
    if (nextStart !== start) {
      const next = partsFromDate(parsed);
      startPartsRef.current = next;
      setStartParts(next);
    }
    onChange(nextStart, parsed);
  }

  function setStartPart(key: keyof DateParts, raw: string) {
    const digits = toAsciiDigits(raw)
      .replace(/\D/g, "")
      .slice(0, key === "year" ? 4 : 2);
    const next = { ...startPartsRef.current, [key]: digits };
    startPartsRef.current = next;
    setStartParts(next);

    // Move on by itself so three quick numbers feel like one flow.
    if (key === "year" && digits.length === 4) startMonthRef.current?.focus();
    if (key === "month" && digits.length === 2) startDayRef.current?.focus();

    const parsed = dateFromParts(next);
    if (!parsed) return;
    setDateError(null);
    applyStart(parsed);
  }

  function setEndPart(key: keyof DateParts, raw: string) {
    const digits = toAsciiDigits(raw)
      .replace(/\D/g, "")
      .slice(0, key === "year" ? 4 : 2);
    const next = { ...endPartsRef.current, [key]: digits };
    endPartsRef.current = next;
    setEndParts(next);

    if (key === "year" && digits.length === 4) endMonthRef.current?.focus();
    if (key === "month" && digits.length === 2) endDayRef.current?.focus();

    const parsed = dateFromParts(next);
    if (!parsed) return;
    setDateError(null);
    applyEnd(parsed);
  }

  function commitStart() {
    const parts = startPartsRef.current;
    const parsed = dateFromParts(parts);
    if (!parsed) {
      const complete = Boolean(parts.year && parts.month && parts.day);
      const touched = Boolean(parts.year || parts.month || parts.day);
      setDateError(
        !touched
          ? "تاریخ شروع را وارد کنید."
          : complete
            ? "تاریخ شروع معتبر نیست."
            : "تاریخ شروع کامل نیست؛ سال، ماه و روز را وارد کنید.",
      );
      return;
    }
    setDateError(null);
    const next = partsFromDate(parsed);
    startPartsRef.current = next;
    setStartParts(next);
    applyStart(parsed);
  }

  function commitEnd() {
    const parts = endPartsRef.current;
    const parsed = dateFromParts(parts);
    if (!parsed) {
      const complete = Boolean(parts.year && parts.month && parts.day);
      const touched = Boolean(parts.year || parts.month || parts.day);
      setDateError(
        !touched
          ? "تاریخ پایان را وارد کنید."
          : complete
            ? "تاریخ پایان معتبر نیست."
            : "تاریخ پایان کامل نیست؛ سال، ماه و روز را وارد کنید.",
      );
      return;
    }
    setDateError(null);
    const next = partsFromDate(parsed);
    endPartsRef.current = next;
    setEndParts(next);
    applyEnd(parsed);
  }

  function partKeyDown(
    event: ReactKeyboardEvent<HTMLInputElement>,
    previous?: RefObject<HTMLInputElement | null>,
  ) {
    if (event.key === "Enter") {
      event.currentTarget.blur();
      return;
    }
    if (
      event.key === "Backspace" &&
      event.currentTarget.value === "" &&
      previous?.current
    ) {
      previous.current.focus();
    }
  }

  function goMonth(delta: number) {
    setView((current) => {
      const total = current.jy * 12 + (current.jm - 1) + delta;
      return { jy: Math.floor(total / 12), jm: (total % 12) + 1 };
    });
  }

  return (
    <div className="rounded-2xl border border-ink-200 bg-card">
      <div className="border-b border-ink-100 bg-brand-50/60 px-3 py-3 dark:bg-brand-900/30">
        {start && end ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-lg font-black text-brand-900 sm:text-xl">
              <span className="tabular">{formatJalali(start, "numeric")}</span>
              <span className="text-[0.6875rem] font-bold text-ink-500">تا</span>
              <span className="tabular">{formatJalali(end, "numeric")}</span>
            </div>
            <span className="rounded-full bg-card px-2.5 py-1 text-[0.6875rem] font-bold text-brand-700 ring-1 ring-brand-200">
              {toPersianDigits(totalDays)} روز
            </span>
          </div>
        ) : (
          <p className="text-[0.6875rem] text-ink-500">
            تاریخ شروع را انتخاب کنید؛ بازه پیش‌فرض ۳۰ روز است. برای بازه دلخواه،
            شروع و پایان را انتخاب کنید.
          </p>
        )}
      </div>

      <div className="grid gap-3 border-b border-ink-100 p-2.5 sm:grid-cols-2">
        <div className="space-y-1">
          <span className="block text-[0.625rem] font-semibold text-ink-500">
            تاریخ شروع
          </span>
          <div dir="ltr" className="grid grid-cols-[1.5fr_1fr_1fr] gap-1.5">
            <DatePartInput
              inputRef={startYearRef}
              value={startParts.year}
              placeholder="سال"
              ariaLabel="سال شروع"
              maxLength={4}
              onChange={(text) => setStartPart("year", text)}
              onBlur={commitStart}
              onKeyDown={(event) => partKeyDown(event)}
            />
            <DatePartInput
              inputRef={startMonthRef}
              value={startParts.month}
              placeholder="ماه"
              ariaLabel="ماه شروع"
              maxLength={2}
              onChange={(text) => setStartPart("month", text)}
              onBlur={commitStart}
              onKeyDown={(event) => partKeyDown(event, startYearRef)}
            />
            <DatePartInput
              inputRef={startDayRef}
              value={startParts.day}
              placeholder="روز"
              ariaLabel="روز شروع"
              maxLength={2}
              onChange={(text) => setStartPart("day", text)}
              onBlur={commitStart}
              onKeyDown={(event) => partKeyDown(event, startMonthRef)}
            />
          </div>
        </div>
        <div className="space-y-1">
          <span className="block text-[0.625rem] font-semibold text-ink-500">
            تاریخ پایان
          </span>
          <div dir="ltr" className="grid grid-cols-[1.5fr_1fr_1fr] gap-1.5">
            <DatePartInput
              inputRef={endYearRef}
              value={endParts.year}
              placeholder="سال"
              ariaLabel="سال پایان"
              maxLength={4}
              onChange={(text) => setEndPart("year", text)}
              onBlur={commitEnd}
              onKeyDown={(event) => partKeyDown(event)}
            />
            <DatePartInput
              inputRef={endMonthRef}
              value={endParts.month}
              placeholder="ماه"
              ariaLabel="ماه پایان"
              maxLength={2}
              onChange={(text) => setEndPart("month", text)}
              onBlur={commitEnd}
              onKeyDown={(event) => partKeyDown(event, endYearRef)}
            />
            <DatePartInput
              inputRef={endDayRef}
              value={endParts.day}
              placeholder="روز"
              ariaLabel="روز پایان"
              maxLength={2}
              onChange={(text) => setEndPart("day", text)}
              onBlur={commitEnd}
              onKeyDown={(event) => partKeyDown(event, endMonthRef)}
            />
          </div>
        </div>
        {dateError ? (
          <p className="text-[0.625rem] font-medium text-danger-600 sm:col-span-2">
            {dateError}
          </p>
        ) : null}
      </div>

      <div className="flex items-center justify-between gap-1 border-b border-ink-100 px-2 py-2">
        <button
          type="button"
          onClick={() => goMonth(-1)}
          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-ink-100"
          aria-label="ماه قبل"
        >
          <Icon name="chevron-right" className="h-4 w-4" />
        </button>
        <span className="flex-1 text-center text-xs font-bold text-ink-800 sm:text-sm">
          {formatJalaliMonth(view.jy, view.jm)}
        </span>
        <button
          type="button"
          onClick={() => goMonth(1)}
          className="rounded-lg p-1.5 text-ink-500 transition hover:bg-ink-100"
          aria-label="ماه بعد"
        >
          <Icon name="chevron-left" className="h-4 w-4" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-0.5 px-2 pt-2 text-center">
        {WEEKDAY_SHORT.map((day, index) => (
          <span
            key={`${day}-${index}`}
            className="py-1 text-[0.625rem] font-bold text-ink-500"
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
          const g = toGregorian(view.jy, view.jm, day);
          const dateString = `${g.gy}-${String(g.gm).padStart(2, "0")}-${String(g.gd).padStart(2, "0")}`;
          const isStart = Boolean(start) && dateString === start;
          const isEnd = Boolean(end) && dateString === end;
          const inRange = Boolean(start && end) && dateString > start && dateString < end;
          const isToday =
            todayJ.jy === view.jy && todayJ.jm === view.jm && todayJ.jd === day;

          return (
            <button
              key={day}
              type="button"
              onClick={() => pick(day)}
              aria-pressed={isStart || isEnd}
              aria-label={formatJalali(dateString, "weekday")}
              className={cn(
                "relative flex h-8 items-center justify-center rounded-lg text-xs font-semibold transition sm:h-9",
                isStart || isEnd
                  ? "bg-brand-700 text-white shadow-sm"
                  : inRange
                    ? "bg-brand-50 text-brand-800"
                    : isToday
                      ? "bg-ink-100 text-ink-800 ring-1 ring-ink-200"
                      : "text-ink-700 hover:bg-ink-100",
              )}
            >
              {toPersianDigits(day)}
              {isToday && !isStart && !isEnd ? (
                <span className="absolute bottom-1 h-1 w-1 rounded-full bg-brand-500" />
              ) : null}
            </button>
          );
        })}
      </div>

      <div className="space-y-2 border-t border-ink-100 p-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {quickDays.map((count) => (
            <button
              key={count}
              type="button"
              onClick={() => applyQuick(count)}
              className="rounded-lg border border-ink-200 bg-card px-2.5 py-1 text-[0.6875rem] font-bold text-ink-700 transition hover:border-brand-400 hover:text-brand-700"
            >
              {toPersianDigits(count)} روز
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setFirstPick(null);
              onChange(todayValue, addDaysToDateString(todayValue, 29));
            }}
            className="rounded-lg border border-brand-200 bg-brand-50 px-2.5 py-1 text-[0.6875rem] font-bold text-brand-700 transition hover:bg-brand-100"
          >
            از امروز
          </button>
        </div>
      </div>
    </div>
  );
}
