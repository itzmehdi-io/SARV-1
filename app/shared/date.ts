import jalaali from "jalaali-js";

const { jalaaliMonthLength, toGregorian, toJalaali } = jalaali;
import { toAsciiDigits, toPersianDigits } from "./persian";
import { MINUTES_PER_DAY, clockToMinutes } from "./time";

/** ساخت Intl.DateTimeFormat گران است؛ برای هر منطقه زمانی یک بار ساخته می‌شود. */
const ZONE_FORMATTERS = new Map<string, Intl.DateTimeFormat>();

export const PERSIAN_MONTHS = [
  "فروردین",
  "اردیبهشت",
  "خرداد",
  "تیر",
  "مرداد",
  "شهریور",
  "مهر",
  "آبان",
  "آذر",
  "دی",
  "بهمن",
  "اسفند",
];

export const PERSIAN_WEEKDAYS = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنجشنبه",
  "جمعه",
];

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = ZONE_FORMATTERS.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    });
    ZONE_FORMATTERS.set(timeZone, formatter);
  }
  return formatter;
}

function partsInZone(date: Date, timeZone: string) {
  const parts = formatterFor(timeZone).formatToParts(date);
  const get = (type: string) =>
    Number(parts.find((p) => p.type === type)?.value ?? "0");
  return {
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
  };
}

/** Camp-local calendar date (Gregorian) as YYYY-MM-DD. */
export function localDateString(
  date: Date | string = new Date(),
  timeZone = "Asia/Tehran",
): string {
  const d = typeof date === "string" ? new Date(date) : date;
  const p = partsInZone(d, timeZone);
  return `${p.year}-${String(p.month).padStart(2, "0")}-${String(p.day).padStart(2, "0")}`;
}

export function localTimeString(
  iso: string | Date,
  timeZone = "Asia/Tehran",
): string {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const p = partsInZone(d, timeZone);
  return `${String(p.hour).padStart(2, "0")}:${String(p.minute).padStart(2, "0")}`;
}

export function parseDateString(dateStr: string): {
  gy: number;
  gm: number;
  gd: number;
} {
  const [gy, gm, gd] = dateStr.split("-").map(Number);
  return { gy, gm, gd };
}

export function gregorianToDateString(gy: number, gm: number, gd: number) {
  return `${gy}-${String(gm).padStart(2, "0")}-${String(gd).padStart(2, "0")}`;
}

/** Parse a typed Jalali date (Persian or Latin digits) into YYYY-MM-DD. */
export function parseJalaliDateString(value: string): string | null {
  const ascii = toAsciiDigits(value.trim()).replace(/[-–]/g, "/");
  const match = /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/.exec(ascii);
  if (!match) return null;
  const jy = Number(match[1]);
  const jm = Number(match[2]);
  const jd = Number(match[3]);
  if (jy < 1200 || jy > 1600 || jm < 1 || jm > 12 || jd < 1 || jd > jalaaliMonthLength(jy, jm)) {
    return null;
  }
  const g = toGregorian(jy, jm, jd);
  return gregorianToDateString(g.gy, g.gm, g.gd);
}

/** Persian week index: 0 = شنبه … 6 = جمعه. */
export function persianWeekdayIndex(dateStr: string): number {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  return (dow + 1) % 7;
}

export function formatJalali(
  dateStr: string,
  style: "long" | "numeric" | "monthDay" | "weekday" = "long",
): string {
  const { gy, gm, gd } = parseDateString(dateStr);
  const j = toJalaali(gy, gm, gd);
  const month = PERSIAN_MONTHS[j.jm - 1] ?? "";
  if (style === "numeric") {
    return toPersianDigits(
      `${j.jy}/${String(j.jm).padStart(2, "0")}/${String(j.jd).padStart(2, "0")}`,
    );
  }
  if (style === "monthDay") {
    return `${toPersianDigits(j.jd)} ${month}`;
  }
  const base = `${toPersianDigits(j.jd)} ${month} ${toPersianDigits(j.jy)}`;
  if (style === "weekday") {
    const weekday = PERSIAN_WEEKDAYS[persianWeekdayIndex(dateStr)];
    return `${weekday} ${base}`;
  }
  return base;
}

export function formatJalaliMonth(jy: number, jm: number): string {
  return `${PERSIAN_MONTHS[jm - 1]} ${toPersianDigits(jy)}`;
}

export function addDaysToDateString(dateStr: string, days: number): string {
  const { gy, gm, gd } = parseDateString(dateStr);
  const d = new Date(Date.UTC(gy, gm - 1, gd + days));
  return gregorianToDateString(
    d.getUTCFullYear(),
    d.getUTCMonth() + 1,
    d.getUTCDate(),
  );
}

export function todayLocalDate(timeZone = "Asia/Tehran"): string {
  return localDateString(new Date(), timeZone);
}

export function tzOffsetMs(utcMs: number, timeZone: string): number {
  const p = partsInZone(new Date(utcMs), timeZone);
  const asUtc = Date.UTC(
    p.year,
    p.month - 1,
    p.day,
    p.hour,
    p.minute,
    p.second,
  );
  return asUtc - utcMs + (utcMs % 1000);
}

/**
 * Converts a camp-local wall clock date+time to a UTC ISO timestamp.
 * `24:00` rolls over to 00:00 of the following day instead of being treated as
 * the midnight that starts the same day.
 */
export function zonedDateTimeToUtcIso(
  dateStr: string,
  timeStr: string,
  timeZone: string,
): string {
  const minutes = clockToMinutes(timeStr);
  if (!Number.isFinite(minutes)) {
    throw new RangeError(`Invalid clock time: ${timeStr}`);
  }
  const rollsToNextDay = minutes >= MINUTES_PER_DAY;
  const targetDate = rollsToNextDay
    ? addDaysToDateString(dateStr, 1)
    : dateStr;
  const { gy, gm, gd } = parseDateString(targetDate);
  const dayMinutes = minutes % MINUTES_PER_DAY;
  const hh = Math.floor(dayMinutes / 60);
  const mm = dayMinutes % 60;
  const guess = Date.UTC(gy, gm - 1, gd, hh, mm, 0, 0);
  const offset1 = tzOffsetMs(guess, timeZone);
  let actual = guess - offset1;
  const offset2 = tzOffsetMs(actual, timeZone);
  if (offset2 !== offset1) actual = guess - offset2;
  return new Date(actual).toISOString();
}

/** True when a camp-local date+time is after the supplied instant (default: now). */
export function isFutureLocalDateTime(
  dateStr: string,
  timeStr: string,
  timeZone: string,
  now: Date = new Date(),
): boolean {
  return (
    new Date(zonedDateTimeToUtcIso(dateStr, timeStr, timeZone)).getTime() >
    now.getTime()
  );
}

export function nextLocalMidnightUtc(
  timeZone: string,
  now: Date = new Date(),
): number {
  const tomorrow = addDaysToDateString(localDateString(now, timeZone), 1);
  return new Date(zonedDateTimeToUtcIso(tomorrow, "00:00", timeZone)).getTime();
}

/** Number of days in an inclusive [start, end] range of YYYY-MM-DD strings. */
export function inclusiveDays(start: string, end: string): number {
  const from = Date.parse(`${start}T00:00:00Z`);
  const to = Date.parse(`${end}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86_400_000) + 1;
}

export function minutesBetween(
  startIso: string,
  endIso: string | null,
): number | null {
  if (!endIso) return null;
  const ms = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return null;
  return Math.floor(ms / 60000);
}

export function formatDurationFa(minutes: number | null): string {
  if (minutes === null) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h === 0) return `${toPersianDigits(m)} دقیقه`;
  if (m === 0) return `${toPersianDigits(h)} ساعت`;
  return `${toPersianDigits(h)} ساعت و ${toPersianDigits(m)} دقیقه`;
}

export function formatClockFa(iso: string | null, timeZone: string): string {
  if (!iso) return "—";
  return toPersianDigits(localTimeString(iso, timeZone));
}

export function jalaliMonthRange(dateStr: string): {
  from: string;
  to: string;
} {
  const { gy, gm, gd } = parseDateString(dateStr);
  const j = toJalaali(gy, gm, gd);
  const first = toGregorian(j.jy, j.jm, 1);
  const last = toGregorian(j.jy, j.jm, jalaaliMonthLength(j.jy, j.jm));
  return {
    from: gregorianToDateString(first.gy, first.gm, first.gd),
    to: gregorianToDateString(last.gy, last.gm, last.gd),
  };
}

export function weekRange(dateStr: string): { from: string; to: string } {
  const dow = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  const sinceSaturday = (dow + 1) % 7;
  const from = addDaysToDateString(dateStr, -sinceSaturday);
  return { from, to: addDaysToDateString(from, 6) };
}

export function lastNDays(
  dateStr: string,
  n: number,
): { from: string; to: string } {
  return { from: addDaysToDateString(dateStr, -(n - 1)), to: dateStr };
}

/** Validate a YYYY-MM-DD string, rejecting calendar-invalid dates. */
export function isDateString(value: string | null | undefined): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(parsed.getTime()) &&
    parsed.toISOString().slice(0, 10) === value
  );
}

/** Shared range resolution for report pages and Excel exports. */
export function resolveReportRange(
  params: URLSearchParams,
  today: string,
): { from: string; to: string } {
  const get = (key: string) => params.get(key)?.trim() ?? "";
  const range = get("range");
  let from: string;
  let to: string;
  if (range === "today") {
    from = today;
    to = today;
  } else if (range === "month") {
    ({ from, to } = jalaliMonthRange(today));
  } else if (range === "last30") {
    ({ from, to } = lastNDays(today, 30));
  } else {
    ({ from, to } = weekRange(today));
  }
  if (isDateString(get("from"))) from = get("from");
  if (isDateString(get("to"))) to = get("to");
  if (from > to) [from, to] = [to, from];
  // Cap the window so an accidental multi-year range cannot load every
  // session into memory on the single server process.
  const MAX_REPORT_DAYS = 366;
  if (inclusiveDays(from, to) > MAX_REPORT_DAYS) {
    from = addDaysToDateString(to, -(MAX_REPORT_DAYS - 1));
  }
  return { from, to };
}

/** Weekly grid pages get one extra guard so a huge range cannot build a
 * multi-thousand-column table in the browser. */
export const MAX_WEEKLY_REPORT_DAYS = 62;

export function resolveWeeklyReportRange(
  params: URLSearchParams,
  today: string,
): { from: string; to: string } {
  const { from, to } = resolveReportRange(params, today);
  if (inclusiveDays(from, to) <= MAX_WEEKLY_REPORT_DAYS) return { from, to };
  return {
    from: addDaysToDateString(to, -(MAX_WEEKLY_REPORT_DAYS - 1)),
    to,
  };
}
