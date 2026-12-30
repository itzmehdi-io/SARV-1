import { describe, expect, it } from "vitest";
import {
  WEEKLY_CELL_KEYS,
  WEEKLY_CELL_LABELS,
  WEEKLY_PRIMARY_CELL_KEYS,
  WEEKLY_PRIMARY_CELL_LABELS,
  weeklyGridHasSecondSession,
} from "./weekly-attendance";

const day = (overrides: Partial<Record<string, string | null>> = {}) => ({
  entry1: null,
  exit1: null,
  entry2: null,
  exit2: null,
  ...overrides,
});

describe("weekly attendance columns", () => {
  it("keeps the primary entry/exit pair for a regular single-session range", () => {
    const rows = [
      { days: { "2026-01-01": day({ entry1: "08:00", exit1: "10:00" }) } },
      { days: { "2026-01-01": day() } },
    ];
    expect(weeklyGridHasSecondSession(rows)).toBe(false);
    expect(WEEKLY_PRIMARY_CELL_KEYS).toEqual(["entry1", "exit1"]);
    expect(WEEKLY_PRIMARY_CELL_LABELS).toEqual(["ورود", "خروج"]);
  });

  it("adds the second-session columns as soon as any day has a second punch", () => {
    const rows = [
      { days: { "2026-01-01": day({ entry1: "08:00", exit1: "10:00" }) } },
      {
        days: {
          "2026-01-01": day({ entry2: "13:00", exit2: "15:00" }),
        },
      },
    ];
    expect(weeklyGridHasSecondSession(rows)).toBe(true);
    expect(WEEKLY_CELL_KEYS).toEqual(["entry1", "exit1", "entry2", "exit2"]);
    expect(WEEKLY_CELL_LABELS).toEqual(["ورود", "خروج", "ورود ۲", "خروج ۲"]);
  });
});
