export const WEEKLY_CELL_KEYS = [
  "entry1",
  "exit1",
  "entry2",
  "exit2",
] as const;

export const WEEKLY_CELL_LABELS = ["ورود", "خروج", "ورود ۲", "خروج ۲"] as const;

export const WEEKLY_PRIMARY_CELL_KEYS = ["entry1", "exit1"] as const;

export const WEEKLY_PRIMARY_CELL_LABELS = ["ورود", "خروج"] as const;

type WeeklyDayLike = {
  entry1: string | null;
  exit1: string | null;
  entry2: string | null;
  exit2: string | null;
};

export function weeklyGridHasSecondSession(
  rows: { days: Record<string, WeeklyDayLike> }[],
): boolean {
  return rows.some((row) =>
    Object.values(row.days).some((day) => Boolean(day.entry2 || day.exit2)),
  );
}
