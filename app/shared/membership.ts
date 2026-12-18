import { formatJalali, inclusiveDays, addDaysToDateString } from "./date";
import { toPersianDigits } from "./persian";

export type MembershipStatus = {
  state: "none" | "active" | "expired";
  /** Remaining days including today; null when no end date is set. */
  daysLeft: number | null;
};

/** Membership state for a camp-local YYYY-MM-DD date. */
export function membershipState(
  _start: string | null,
  end: string | null,
  today: string,
): MembershipStatus {
  if (!end) return { state: "none", daysLeft: null };
  if (today > end) return { state: "expired", daysLeft: 0 };
  return { state: "active", daysLeft: inclusiveDays(today, end) };
}

export function membershipStatusText(
  start: string | null,
  end: string | null,
  today: string,
): string {
  const { state, daysLeft } = membershipState(start, end, today);
  if (state === "none") return "اعتبار عضویت تعیین نشده است";
  if (state === "expired") return "اعتبار عضویت به پایان رسیده است";
  return `${toPersianDigits(daysLeft ?? 0)} روز اعتبار باقی مانده`;
}

/** «تاریخ پایان عضویت: ۱۴۰۵/۰۹/۳۰» — membership is defined by its end date. */
export function membershipEndText(end: string | null): string {
  if (!end) return "تاریخ پایان عضویت تعیین نشده";
  return `تاریخ پایان عضویت: ${formatJalali(end, "numeric")}`;
}

/** Just the Jalali end date, or a dash when it is not set yet. */
export function membershipEndDateText(end: string | null): string {
  return end ? formatJalali(end, "numeric") : "—";
}

/** Default membership end date: today plus 29 days (30 inclusive days). */
export function defaultMembershipEnd(today: string): string {
  return addDaysToDateString(today, 29);
}

/**
 * Default end date for approving a renewal: extend from whichever is later,
 * the member's current end or today, so an early renewal never silently
 * eats the days the member already paid for.
 */
export function renewalDefaultMembershipEnd(
  today: string,
  currentEnd: string | null,
): string {
  const base = currentEnd && currentEnd > today ? currentEnd : today;
  return addDaysToDateString(base, 29);
}
