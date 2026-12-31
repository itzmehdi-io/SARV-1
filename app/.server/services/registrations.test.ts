import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionUser } from "~/shared/types";

let env: typeof import("../env").env;
let updateStudentMembership: typeof import("./registrations").updateStudentMembership;

let seq = 0;

const admin: AdminSessionUser = {
  role: "admin",
  sessionId: "admin-session",
  adminId: "admin-1",
  username: "admin",
  displayName: "مدیر تست",
  adminRole: "owner",
  adminRoles: ["owner"],
  isPrimary: true,
  isDeveloper: false,
};

async function makeStudent(membershipEnd: string | null): Promise<string> {
  seq += 1;
  const id = `membership-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, membership_start, membership_end, created_at, updated_at)
     VALUES (?, ?, 'علی', 'احمدی', 'علی احمدی', 'احمدی علی', ?, 1, ?, ?, ?, ?)`,
  )
    .bind(id, String(5000000000 + seq), 100 + seq, "2026-01-01", membershipEnd, now, now)
    .run();
  return id;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({ updateStudentMembership } = await import("./registrations"));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("updateStudentMembership", () => {
  it("lets an admin shorten a membership end date set by mistake", async () => {
    const studentId = await makeStudent("2027-02-20");

    const result = await updateStudentMembership(
      studentId,
      { end: "2027-01-22" },
      admin,
    );

    expect(result.ok).toBe(true);
    const row = await env.DB.prepare(
      "SELECT membership_end FROM students WHERE id = ?",
    )
      .bind(studentId)
      .first<{ membership_end: string | null }>();
    expect(row?.membership_end).toBe("2027-01-22");

    const audit = await env.DB.prepare(
      "SELECT action, before_json, after_json FROM audit_logs WHERE target_id = ? ORDER BY created_at DESC LIMIT 1",
    )
      .bind(studentId)
      .first<{ action: string; before_json: string; after_json: string }>();
    expect(audit?.action).toBe("student.membership");
    expect(JSON.parse(audit!.before_json).membershipEnd).toBe("2027-02-20");
    expect(JSON.parse(audit!.after_json).membershipEnd).toBe("2027-01-22");
  });

  it("still rejects an end date in the past without changing the record", async () => {
    const studentId = await makeStudent("2027-02-20");

    const result = await updateStudentMembership(
      studentId,
      { end: "2026-12-21" },
      admin,
    );

    expect(result).toEqual({
      ok: false,
      error: "تاریخ پایان عضویت نمی‌تواند در گذشته باشد.",
    });
    const row = await env.DB.prepare(
      "SELECT membership_end FROM students WHERE id = ?",
    )
      .bind(studentId)
      .first<{ membership_end: string | null }>();
    expect(row?.membership_end).toBe("2027-02-20");
  });
});
