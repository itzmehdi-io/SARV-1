import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Operational report analytics: absentees, hourly density and the weekly
 * trend. Runs against an in-memory SQLite database.
 */

let env: typeof import("../env").env;
let reports: typeof import("./reports");
let invalidateSettingsCache: typeof import("./settings").invalidateSettingsCache;

let seq = 0;

async function setSetting(key: string, value: string) {
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(key, value, new Date().toISOString())
    .run();
}

async function setWorkHoursDisabled() {
  const day = { enabled: false, start: "07:00", end: "20:00" };
  const workHours = Object.fromEntries(
    ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((key) => [key, day]),
  );
  await setSetting("work_hours", JSON.stringify(workHours));
  invalidateSettingsCache();
}

async function makeStudent(options: {
  seatNo?: number;
  active?: boolean;
  membershipStart?: string | null;
  membershipEnd?: string | null;
  firstName?: string;
} = {}): Promise<string> {
  seq += 1;
  const id = `analytics-student-${seq}`;
  const seatNo = options.seatNo ?? 100 + seq;
  const active = options.active ?? true;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at, membership_start,
        membership_end)
     VALUES (?, ?, ?, 'آزمون', 'آزمون', 'آزمون', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      String(3000000000 + seq),
      options.firstName ?? `عضو${seq}`,
      seatNo,
      active ? 1 : 0,
      now,
      now,
      options.membershipStart ?? "2026-01-01",
      options.membershipEnd === undefined ? "2027-01-01" : options.membershipEnd,
    )
    .run();
  return id;
}

async function insertSession(options: {
  studentId: string;
  date: string;
  slot?: number;
  entryAt: string;
  exitAt?: string | null;
  entryStatus?: "approved" | "pending";
  exitStatus?: "approved" | "pending" | null;
}): Promise<void> {
  seq += 1;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source,
        entry_status, exit_at, exit_source, exit_status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 'self', ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      `analytics-session-${seq}`,
      options.studentId,
      options.date,
      options.slot ?? 1,
      options.entryAt,
      options.entryStatus ?? "approved",
      options.exitAt ?? null,
      options.exitAt ? "self" : null,
      options.exitAt ? (options.exitStatus ?? "approved") : null,
      now,
      now,
    )
    .run();
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  reports = await import("./reports");
  ({ invalidateSettingsCache } = await import("./settings"));
  await setSetting("timezone", "UTC");
  await setWorkHoursDisabled();
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("getAbsentees", () => {
  it("lists active, seated members with a valid membership and no punch", async () => {
    const date = "2026-12-10";
    const absent = await makeStudent({ membershipEnd: "2026-12-31" });
    const punched = await makeStudent({ membershipEnd: "2026-12-31" });
    const pending = await makeStudent({ membershipEnd: "2026-12-31" });
    const inactive = await makeStudent({
      active: false,
      membershipEnd: "2026-12-31",
    });
    const unseated = await makeStudent({
      seatNo: 0,
      membershipEnd: "2026-12-31",
    });
    const expired = await makeStudent({ membershipEnd: "2026-12-09" });
    const future = await makeStudent({
      membershipStart: "2026-12-11",
      membershipEnd: "2027-01-30",
    });
    const endsToday = await makeStudent({ membershipEnd: "2026-12-10" });
    const startsToday = await makeStudent({
      membershipStart: "2026-12-10",
      membershipEnd: "2027-01-30",
    });
    const punchedYesterday = await makeStudent({
      membershipEnd: "2026-12-31",
    });

    await insertSession({
      studentId: punched,
      date,
      entryAt: "2026-12-10T08:00:00.000Z",
      exitAt: "2026-12-10T09:00:00.000Z",
    });
    await insertSession({
      studentId: pending,
      date,
      entryAt: "2026-12-10T08:30:00.000Z",
      entryStatus: "pending",
    });
    await insertSession({
      studentId: punchedYesterday,
      date: "2026-12-09",
      entryAt: "2026-12-09T08:00:00.000Z",
      exitAt: "2026-12-09T09:00:00.000Z",
    });

    const rows = await reports.getAbsentees(date);
    const ids = rows.map((row) => row.studentId).sort();

    expect(ids).toEqual([absent, endsToday, punchedYesterday, startsToday].sort());
    expect(ids).not.toContain(punched);
    expect(ids).not.toContain(pending);
    expect(ids).not.toContain(inactive);
    expect(ids).not.toContain(unseated);
    expect(ids).not.toContain(expired);
    expect(ids).not.toContain(future);

    const row = rows.find((item) => item.studentId === absent)!;
    expect(row).toMatchObject({
      firstName: expect.any(String),
      lastName: "آزمون",
      seatNo: expect.any(Number),
    });
    expect(JSON.parse(JSON.stringify(row))).not.toHaveProperty("membershipEnd");
  });
});

describe("getHourlyDensity", () => {
  it("splits approved sessions across local hours and ignores pending entries", async () => {
    const date = "2026-12-20";
    const s1 = await makeStudent();
    const s2 = await makeStudent();
    const s3 = await makeStudent();
    const s4 = await makeStudent();
    const s5 = await makeStudent();

    // 08:10 -> 09:40
    await insertSession({
      studentId: s1,
      date,
      entryAt: "2026-12-20T08:10:00.000Z",
      exitAt: "2026-12-20T09:40:00.000Z",
    });
    // 09:00 -> 10:00
    await insertSession({
      studentId: s2,
      date,
      entryAt: "2026-12-20T09:00:00.000Z",
      exitAt: "2026-12-20T10:00:00.000Z",
    });
    // Pending entry never counts.
    await insertSession({
      studentId: s3,
      date,
      entryAt: "2026-12-20T10:00:00.000Z",
      entryStatus: "pending",
    });
    // Open session runs until `now` (12:00), capped at the day end.
    await insertSession({
      studentId: s4,
      date,
      entryAt: "2026-12-20T11:00:00.000Z",
    });
    // A pending exit is treated as still open (exit_at ignored).
    await insertSession({
      studentId: s5,
      date,
      entryAt: "2026-12-20T10:00:00.000Z",
      exitAt: "2026-12-20T10:30:00.000Z",
      exitStatus: "pending",
    });

    const buckets = await reports.getHourlyDensity(
      date,
      "UTC",
      new Date("2026-12-20T11:30:00.000Z"),
    );
    expect(buckets).toHaveLength(24);
    const byHour = new Map(buckets.map((bucket) => [bucket.hour, bucket]));

    expect(byHour.get(8)).toEqual({ hour: 8, members: 1, minutes: 50 });
    expect(byHour.get(9)).toEqual({ hour: 9, members: 2, minutes: 100 });
    expect(byHour.get(10)).toEqual({ hour: 10, members: 1, minutes: 60 });
    expect(byHour.get(11)).toEqual({ hour: 11, members: 2, minutes: 60 });
    expect(byHour.get(12)).toEqual({ hour: 12, members: 0, minutes: 0 });
    expect(buckets.reduce((sum, bucket) => sum + bucket.minutes, 0)).toBe(270);
    expect(buckets.every((bucket) => bucket.members <= 5)).toBe(true);
  });

  it("maps UTC instants into the camp timezone's local hours and clamps to the day", async () => {
    const date = "2026-12-21";
    const student = await makeStudent();
    // 05:00Z -> 06:00Z is 08:30 -> 09:30 in Asia/Tehran (UTC+03:30).
    await insertSession({
      studentId: student,
      date,
      entryAt: "2026-12-21T05:00:00.000Z",
      exitAt: "2026-12-21T06:00:00.000Z",
    });
    // A late session whose recorded exit passes midnight is capped at 24:00.
    const late = await makeStudent();
    await insertSession({
      studentId: late,
      date,
      entryAt: "2026-12-21T20:30:00.000Z", // 24:00 local
      exitAt: "2026-12-21T21:30:00.000Z",
    });

    const buckets = await reports.getHourlyDensity(
      date,
      "Asia/Tehran",
      new Date("2026-12-22T12:00:00.000Z"),
    );
    const byHour = new Map(buckets.map((bucket) => [bucket.hour, bucket]));

    expect(byHour.get(8)).toEqual({ hour: 8, members: 1, minutes: 30 });
    expect(byHour.get(9)).toEqual({ hour: 9, members: 1, minutes: 30 });
    expect(byHour.get(10)).toEqual({ hour: 10, members: 0, minutes: 0 });
    expect(byHour.get(23)).toEqual({ hour: 23, members: 0, minutes: 0 });
    expect(buckets.reduce((sum, bucket) => sum + bucket.minutes, 0)).toBe(60);
  });
});

describe("getWeeklyTrend", () => {
  it("buckets approved sessions into Saturday-starting weeks, oldest first", async () => {
    // 2027-06-16 is a Wednesday; its Persian week starts Saturday 2027-06-12.
    const endDate = "2027-06-16";
    const s1 = await makeStudent();
    const s2 = await makeStudent();
    const s3 = await makeStudent();
    const s4 = await makeStudent();

    // Two weeks before: Sat 2027-05-29 .. Fri 2027-06-04.
    await insertSession({
      studentId: s1,
      date: "2027-06-01",
      slot: 1,
      entryAt: "2027-06-01T08:00:00.000Z",
      exitAt: "2027-06-01T09:30:00.000Z",
    });
    await insertSession({
      studentId: s2,
      date: "2027-06-01",
      slot: 1,
      entryAt: "2027-06-01T09:00:00.000Z",
      exitAt: "2027-06-01T10:00:00.000Z",
    });
    await insertSession({
      studentId: s1,
      date: "2027-06-01",
      slot: 2,
      entryAt: "2027-06-01T10:00:00.000Z",
      exitAt: "2027-06-01T10:30:00.000Z",
    });
    // Previous week: Sat 2027-06-05 .. Fri 2027-06-11.
    await insertSession({
      studentId: s3,
      date: "2027-06-08",
      entryAt: "2027-06-08T08:00:00.000Z",
      exitAt: "2027-06-08T08:45:00.000Z",
    });
    // Current week: Sat 2027-06-12 .. Fri 2027-06-18.
    await insertSession({
      studentId: s2,
      date: "2027-06-13",
      slot: 1,
      entryAt: "2027-06-13T08:00:00.000Z",
      exitAt: "2027-06-13T09:00:00.000Z",
    });
    await insertSession({
      studentId: s2,
      date: "2027-06-14",
      slot: 1,
      entryAt: "2027-06-14T09:00:00.000Z",
    });
    await insertSession({
      studentId: s4,
      date: "2027-06-14",
      entryAt: "2027-06-14T09:00:00.000Z",
      entryStatus: "pending",
    });
    // Outside the three-week window.
    await insertSession({
      studentId: s4,
      date: "2027-05-20",
      entryAt: "2027-05-20T08:00:00.000Z",
      exitAt: "2027-05-20T09:00:00.000Z",
    });

    const trend = await reports.getWeeklyTrend(endDate, 3);
    expect(trend).toEqual([
      {
        weekStart: "2027-05-29",
        weekEnd: "2027-06-04",
        presentMembers: 2,
        sessions: 3,
        minutes: 180,
      },
      {
        weekStart: "2027-06-05",
        weekEnd: "2027-06-11",
        presentMembers: 1,
        sessions: 1,
        minutes: 45,
      },
      {
        weekStart: "2027-06-12",
        weekEnd: "2027-06-18",
        presentMembers: 1,
        sessions: 2,
        minutes: 60,
      },
    ]);

    const defaultTrend = await reports.getWeeklyTrend(endDate);
    expect(defaultTrend).toHaveLength(8);
    expect(defaultTrend[0]!.weekStart).toBe("2027-04-24");
    expect(defaultTrend[7]!.weekStart).toBe("2027-06-12");
  });
});

describe("getWeeklyAttendanceGrid", () => {
  it("builds a member × day matrix with four slots and keeps empties null", async () => {
    const first = await makeStudent({ firstName: "آرش" });
    const second = await makeStudent({ firstName: "بهار" });
    const inactive = await makeStudent({ active: false });

    await insertSession({
      studentId: first,
      date: "2027-06-12",
      slot: 1,
      entryAt: "2027-06-12T08:00:00.000Z",
      exitAt: "2027-06-12T09:00:00.000Z",
    });
    await insertSession({
      studentId: first,
      date: "2027-06-12",
      slot: 2,
      entryAt: "2027-06-12T10:00:00.000Z",
      exitAt: "2027-06-12T11:00:00.000Z",
      exitStatus: "pending",
    });
    // Pending entries are not part of the register yet.
    await insertSession({
      studentId: second,
      date: "2027-06-12",
      slot: 1,
      entryAt: "2027-06-12T08:15:00.000Z",
      entryStatus: "pending",
    });
    // An inactive member with a historical session in range still appears.
    await insertSession({
      studentId: inactive,
      date: "2027-06-14",
      entryAt: "2027-06-14T08:00:00.000Z",
    });

    const grid = await reports.getWeeklyAttendanceGrid(
      "2027-06-12",
      "2027-06-15",
    );
    expect(grid.dates).toEqual([
      "2027-06-12",
      "2027-06-13",
      "2027-06-14",
      "2027-06-15",
    ]);
    const rowIds = grid.rows.map((row) => row.studentId);
    expect(rowIds).toContain(first);
    expect(rowIds).toContain(second);
    expect(rowIds).toContain(inactive);

    const firstRow = grid.rows.find((row) => row.studentId === first)!;
    expect(firstRow.days["2027-06-12"]).toEqual({
      entry1: "2027-06-12T08:00:00.000Z",
      exit1: "2027-06-12T09:00:00.000Z",
      entry2: "2027-06-12T10:00:00.000Z",
      exit2: null,
    });
    expect(firstRow.days["2027-06-13"]).toBeUndefined();

    const secondRow = grid.rows.find((row) => row.studentId === second)!;
    expect(secondRow.days).toEqual({});

    const inactiveRow = grid.rows.find((row) => row.studentId === inactive)!;
    expect(inactiveRow.days["2027-06-14"]).toEqual({
      entry1: "2027-06-14T08:00:00.000Z",
      exit1: null,
      entry2: null,
      exit2: null,
    });
  });
});
