import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

let env: typeof import("../env").env;
let getStudentNotifications: typeof import("./notifications").getStudentNotifications;

let seq = 0;

async function makeStudent(membershipEnd: string | null): Promise<string> {
  seq += 1;
  const id = `notification-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, membership_start, membership_end, created_at, updated_at)
     VALUES (?, ?, 'علی', 'احمدی', 'علی احمدی', 'احمدی علی', ?, 1, ?, ?, ?, ?)`,
  )
    .bind(id, String(4000000000 + seq), 100 + seq, "2026-01-01", membershipEnd, now, now)
    .run();
  return id;
}

const membershipItems = async (studentId: string) =>
  (await getStudentNotifications(studentId)).filter((item) =>
    item.id.startsWith("membership:"),
  );

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({ getStudentNotifications } = await import("./notifications"));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("membership notifications", () => {
  it("reminds three days and one day before the membership ends", async () => {
    const studentId = await makeStudent("2026-12-25");

    // Four days before expiry: no reminder yet.
    vi.setSystemTime(new Date("2026-12-21T10:00:00.000Z"));
    expect(await membershipItems(studentId)).toEqual([]);

    // Three days before expiry.
    vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
    const threeDays = await membershipItems(studentId);
    expect(threeDays).toHaveLength(1);
    expect(threeDays[0]).toMatchObject({
      id: "membership:expiring:2026-12-25:3",
      title: "اعتبار عضویت شما در حال تمام شدن است",
      href: "/me/membership",
      icon: "warning",
    });
    expect(threeDays[0].description).toContain("۳ روز");
    expect(threeDays[0].description).toContain("تمدید");

    // Two days before expiry: no duplicate reminder.
    vi.setSystemTime(new Date("2026-12-23T10:00:00.000Z"));
    expect(await membershipItems(studentId)).toEqual([]);

    // One day before expiry gets its own unread notification.
    vi.setSystemTime(new Date("2026-12-24T10:00:00.000Z"));
    const oneDay = await membershipItems(studentId);
    expect(oneDay).toHaveLength(1);
    expect(oneDay[0]).toMatchObject({
      id: "membership:expiring:2026-12-25:1",
      title: "اعتبار عضویت شما در حال تمام شدن است",
      href: "/me/membership",
      icon: "warning",
    });
    expect(oneDay[0].description).toContain("۱ روز");
    expect(oneDay[0].description).toContain("تمدید");

    // On the last day the membership is still active, with no new stage.
    vi.setSystemTime(new Date("2026-12-25T10:00:00.000Z"));
    expect(await membershipItems(studentId)).toEqual([]);
  });

  it("notifies the member after the membership has expired", async () => {
    const studentId = await makeStudent("2026-12-21");

    const expired = await membershipItems(studentId);
    expect(expired).toHaveLength(1);
    expect(expired[0]).toMatchObject({
      id: "membership:expired:2026-12-21",
      title: "اعتبار عضویت شما به پایان رسیده است",
      href: "/me/membership",
      icon: "warning",
    });
    expect(expired[0].description).toContain("تمام شده است");
    expect(expired[0].description).toContain("تمدید");
  });

  it("does not send membership notifications when no end date is set", async () => {
    const studentId = await makeStudent(null);
    expect(await membershipItems(studentId)).toEqual([]);
  });
});
