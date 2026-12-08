/**
 * Helpers for the 24-hour clock shared by the server, the forms and the tests.
 *
 * `24:00` is a special end-of-day marker: as a time of day it is the same as
 * `00:00`, but inside a range (for example work hours) it must be treated as
 * minute 1440 so a window can end exactly at midnight.
 */

export const MINUTES_PER_DAY = 1440;

/** 00:00 … 23:59 plus the end-of-day marker 24:00. */
export const CLOCK_TIME_RE = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;

export const CLOCK_TIME_MESSAGE = "ساعت باید بین ۰۰:۰۰ تا ۲۴:۰۰ باشد";

export function isClockTime(value: string): boolean {
  return CLOCK_TIME_RE.test(value);
}

/** Collapses the end-of-day marker into the equivalent time of day. */
export function normalizeClockTime(value: string): string {
  return value === "24:00" ? "00:00" : value;
}

/**
 * Minutes from midnight. Invalid values produce NaN, while the end-of-day
 * marker becomes 1440 so `time < end` still works for a midnight boundary.
 */
export function clockToMinutes(value: string): number {
  if (!isClockTime(value)) return Number.NaN;
  if (value === "24:00") return MINUTES_PER_DAY;
  const [hour, minute] = value.split(":").map(Number);
  return hour * 60 + minute;
}

/** Positive when `a` is later than `b` (24:00 counts as the last minute). */
export function compareClockTimes(a: string, b: string): number {
  return clockToMinutes(a) - clockToMinutes(b);
}

/** True when selecting this time means rolling over into the next day. */
export function crossesMidnight(value: string): boolean {
  return value === "24:00";
}
