import { describe, expect, it } from "vitest";
import {
  compareClockTimes,
  clockToMinutes,
  crossesMidnight,
  normalizeClockTime,
} from "~/shared/time";
import {
  isFutureLocalDateTime,
  localDateString,
  localTimeString,
  zonedDateTimeToUtcIso,
} from "~/shared/date";
import { WORK_DAYS } from "~/shared/constants";
import {
  attendanceCreateSchema,
  workHoursSchema,
} from "~/shared/schemas";

describe("24-hour clock helpers", () => {
  it("normalizes the end-of-day marker to a time of day", () => {
    expect(normalizeClockTime("24:00")).toBe("00:00");
    expect(normalizeClockTime("08:15")).toBe("08:15");
  });

  it("counts 24:00 as minute 1440 for range comparisons", () => {
    expect(clockToMinutes("00:00")).toBe(0);
    expect(clockToMinutes("07:30")).toBe(450);
    expect(clockToMinutes("23:59")).toBe(1439);
    expect(clockToMinutes("24:00")).toBe(1440);
    expect(compareClockTimes("24:00", "23:59")).toBeGreaterThan(0);
    expect(crossesMidnight("24:00")).toBe(true);
  });

  it("rejects malformed values instead of silently coercing them", () => {
    expect(Number.isNaN(clockToMinutes("24:01"))).toBe(true);
    expect(Number.isNaN(clockToMinutes("7:00"))).toBe(true);
  });
});

describe("zonedDateTimeToUtcIso", () => {
  it("rolls attendance recorded at 24:00 into the next local day", () => {
    const endOfDay = zonedDateTimeToUtcIso(
      "2026-11-18",
      "24:00",
      "Asia/Tehran",
    );
    const nextMidnight = zonedDateTimeToUtcIso(
      "2026-11-19",
      "00:00",
      "Asia/Tehran",
    );

    expect(endOfDay).toBe(nextMidnight);
    expect(localDateString(endOfDay, "Asia/Tehran")).toBe("2026-11-19");
    expect(localTimeString(endOfDay, "Asia/Tehran")).toBe("00:00");
  });
});

describe("isFutureLocalDateTime", () => {
  const now = new Date("2026-11-18T10:00:00.000Z"); // 13:30 in Tehran

  it("rejects a manually selected later time", () => {
    expect(
      isFutureLocalDateTime("2026-11-18", "13:31", "Asia/Tehran", now),
    ).toBe(true);
    expect(
      isFutureLocalDateTime("2026-11-19", "00:00", "Asia/Tehran", now),
    ).toBe(true);
  });

  it("accepts the current minute and historical timestamps", () => {
    expect(
      isFutureLocalDateTime("2026-11-18", "13:30", "Asia/Tehran", now),
    ).toBe(false);
    expect(
      isFutureLocalDateTime("2026-11-17", "23:59", "Asia/Tehran", now),
    ).toBe(false);
  });
});

describe("work hours with a 24:00 end", () => {
  const hours = Object.fromEntries(
    WORK_DAYS.map((day) => [
      day.key,
      { enabled: true, start: "07:00", end: "24:00" },
    ]),
  );

  it("accepts 24:00 as an end boundary", () => {
    expect(workHoursSchema.safeParse(hours).success).toBe(true);
  });

  it("still requires the end to be after the start", () => {
    expect(
      workHoursSchema.safeParse({
        ...hours,
        sat: { enabled: true, start: "24:00", end: "24:00" },
      }).success,
    ).toBe(false);
  });
});

describe("attendance schema with 24:00", () => {
  it("accepts an exit that rolls over to midnight", () => {
    expect(
      attendanceCreateSchema.safeParse({
        studentId: "s1",
        date: "2026-11-18",
        entryTime: "23:00",
        exitTime: "24:00",
      }).success,
    ).toBe(true);
  });

  it("rejects an exit before a 24:00 entry", () => {
    expect(
      attendanceCreateSchema.safeParse({
        studentId: "s1",
        date: "2026-11-18",
        entryTime: "24:00",
        exitTime: "00:00",
      }).success,
    ).toBe(false);
  });
});
