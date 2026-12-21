import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Working-hours enforcement in punchStudent (PR #5): manual self punches
 * must land inside the window, closed days reject every self punch, and an
 * admin at the desk is exempt. Runs against an in-memory SQLite database.
 */

let env: typeof import("../env").env;
let punchStudent: typeof import("./attendance").punchStudent;
let invalidateSettingsCache: typeof import("./settings").invalidateSettingsCache;

let seq = 0;

async function setWorkHours(enabled: boolean) {
  const day = { enabled, start: "07:00", end: "20:00" };
  const workHours = Object.fromEntries(
    ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((key) => [key, day]),
  );
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('work_hours', ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(JSON.stringify(workHours), new Date().toISOString())
    .run();
  invalidateSettingsCache();
}

async function makeStudent(): Promise<string> {
  seq += 1;
  const id = `punch-student-${seq}`;
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at, membership_end)
     VALUES (?, ?, 'تست', 'پانچ', 'تست پانچ', 'تست', ?, 1, ?, ?, '2027-12-31')`,
  )
    .bind(
      id,
      String(1000000000 + seq),
      900 + seq,
      new Date().toISOString(),
      new Date().toISOString(),
    )
    .run();
  return id;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({ punchStudent } = await import("./attendance"));
  ({ invalidateSettingsCache } = await import("./settings"));
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'UTC', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(new Date().toISOString())
    .run();
});

beforeEach(async () => {
  vi.useFakeTimers();
  // Friday 10:00 UTC — inside the 07:00–20:00 window used below.
  vi.setSystemTime(new Date("2026-12-18T10:00:00.000Z"));
  await setWorkHours(true);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("punchStudent working hours", () => {
  it("accepts a manual self punch inside the window, start boundary included", async () => {
    const id = await makeStudent();
    const result = await punchStudent(id, "entry1", "07:00");
    expect(result.ok).toBe(true);
  });

  it("rejects a manual self punch before the window", async () => {
    const id = await makeStudent();
    const result = await punchStudent(id, "entry1", "06:59");
    expect(result.ok).toBe(false);
  });

  it("accepts a manual exit at closing but not after it", async () => {
    vi.setSystemTime(new Date("2026-12-18T20:30:00.000Z"));
    const id = await makeStudent();
    expect((await punchStudent(id, "entry1", "07:00")).ok).toBe(true);
    // Both boundaries are inside the window: entry at the start, exit at the
    // work-day end (20:00) — only times after the end are rejected.
    expect((await punchStudent(id, "exit1", "20:00")).ok).toBe(true);
    const late = await makeStudent();
    expect((await punchStudent(late, "entry1", "07:00")).ok).toBe(true);
    expect((await punchStudent(late, "exit1", "20:01")).ok).toBe(false);
  });

  it("allows a now-exit exactly at the window end", async () => {
    // 20:00 UTC — the end boundary of the window, now-mode (no manual time).
    vi.setSystemTime(new Date("2026-12-18T20:00:00.000Z"));
    const id = await makeStudent();
    expect((await punchStudent(id, "entry1", "07:00")).ok).toBe(true);
    expect((await punchStudent(id, "exit1")).ok).toBe(true);
  });

  it("accepts a now-entry one second before closing", async () => {
    vi.setSystemTime(new Date("2026-12-18T19:59:59.000Z"));
    const id = await makeStudent();
    expect((await punchStudent(id, "entry1")).ok).toBe(true);
  });

  it.each([
    ["20:00:00", undefined],
    ["20:00:30", undefined],
    ["20:00:30", "20:00"],
  ])(
    "rejects a new entry at or after closing (%s, manual: %s)",
    async (clock, manualTime) => {
      vi.setSystemTime(new Date(`2026-12-18T${clock}.000Z`));
      const id = await makeStudent();
      expect((await punchStudent(id, "entry1", manualTime)).ok).toBe(false);
      const row = await env.DB.prepare(
        "SELECT id FROM attendance_sessions WHERE student_id = ?",
      )
        .bind(id)
        .first();
      expect(row).toBeNull();
    },
  );

  it("rejects every self punch on a closed day, manual included", async () => {
    await setWorkHours(false);
    const id = await makeStudent();
    expect((await punchStudent(id, "entry1", "09:00")).ok).toBe(false);
    expect((await punchStudent(id, "entry1")).ok).toBe(false);
  });

  it("lets an admin punch outside the window and on a closed day", async () => {
    const id = await makeStudent();
    expect(
      (await punchStudent(id, "entry1", "06:00", { byAdmin: true })).ok,
    ).toBe(true);

    await setWorkHours(false);
    const closedId = await makeStudent();
    expect(
      (await punchStudent(closedId, "entry1", "09:00", { byAdmin: true })).ok,
    ).toBe(true);
  });

  it("rejects a 24:00 entry time for members and admins alike", async () => {
    const id = await makeStudent();
    expect((await punchStudent(id, "entry1", "24:00")).ok).toBe(false);
    expect(
      (await punchStudent(id, "entry1", "24:00", { byAdmin: true })).ok,
    ).toBe(false);
  });
});
