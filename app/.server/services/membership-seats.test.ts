import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionUser } from "~/shared/types";

/**
 * Expired memberships must not keep their seat reserved: releasing the seat
 * lets both the expired member (when renewing) and other members pick it.
 * Runs against an in-memory SQLite database.
 */

let env: typeof import("../env").env;
let releaseExpiredSeats: typeof import("./membership-seats").releaseExpiredSeats;
let getTakenSeats: typeof import("./registrations").getTakenSeats;
let isSeatAvailable: typeof import("./registrations").isSeatAvailable;
let createRegistrationRequest: typeof import("./registrations").createRegistrationRequest;
let approveRegistrationRequest: typeof import("./registrations").approveRegistrationRequest;
let invalidateSettingsCache: typeof import("./settings").invalidateSettingsCache;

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

const receipt = {
  mime: "image/png",
  size: 10,
  name: "receipt.png",
  data: "AA==",
};

async function makeStudent(
  seatNo: number,
  membershipEnd: string | null,
): Promise<string> {
  seq += 1;
  const id = `seat-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at, membership_end)
     VALUES (?, ?, 'تست', 'صندلی', 'تست صندلی', 'صندلی', ?, 1, ?, ?, ?)`,
  )
    .bind(id, String(2000000000 + seq), seatNo, now, now, membershipEnd)
    .run();
  return id;
}

async function seatOf(id: string): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT seat_no FROM students WHERE id = ?",
  )
    .bind(id)
    .first<{ seat_no: number }>();
  return row?.seat_no ?? -1;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({ releaseExpiredSeats } = await import("./membership-seats"));
  ({
    getTakenSeats,
    isSeatAvailable,
    createRegistrationRequest,
    approveRegistrationRequest,
  } = await import("./registrations"));
  ({ invalidateSettingsCache } = await import("./settings"));
  await env.DB.prepare(
    `INSERT INTO settings (key, value, updated_at) VALUES ('timezone', 'UTC', ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
  )
    .bind(new Date().toISOString())
    .run();
  invalidateSettingsCache();
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("releaseExpiredSeats", () => {
  it("releases seats whose membership ended before today and keeps the rest", async () => {
    const expired = await makeStudent(101, "2026-12-21");
    const endsToday = await makeStudent(102, "2026-12-22");
    const future = await makeStudent(103, "2026-12-23");
    const noEnd = await makeStudent(104, null);

    expect(await releaseExpiredSeats("2026-12-22")).toBeGreaterThanOrEqual(1);

    expect(await seatOf(expired)).toBe(0);
    expect(await seatOf(endsToday)).toBe(102);
    expect(await seatOf(future)).toBe(103);
    expect(await seatOf(noEnd)).toBe(104);
  });

  it("lets the expired member select their own released seat again", async () => {
    const expired = await makeStudent(201, "2026-12-21");

    // getTakenSeats releases expired seats before reading reservations.
    const taken = await getTakenSeats();
    expect(taken).not.toContain(201);
    expect(await seatOf(expired)).toBe(0);
    expect(await isSeatAvailable(201, expired)).toBe(true);

    const request = await createRegistrationRequest({
      studentId: expired,
      seatNo: 201,
      note: null,
      receipt,
    });
    expect(request.ok).toBe(true);
  });

  it("makes the expired seat selectable for another member", async () => {
    const expired = await makeStudent(202, "2026-12-21");
    const other = await makeStudent(203, "2027-12-31");

    expect((await getTakenSeats()).includes(202)).toBe(false);
    expect(await seatOf(expired)).toBe(0);
    expect(await isSeatAvailable(202, other)).toBe(true);

    const request = await createRegistrationRequest({
      studentId: other,
      seatNo: 202,
      note: null,
      receipt,
    });
    expect(request.ok).toBe(true);
  });

  it("lets an admin approve another member for the expired member's old seat", async () => {
    const expired = await makeStudent(160, "2026-12-21");
    const newcomer = await makeStudent(0, null);

    const created = await createRegistrationRequest({
      studentId: newcomer,
      seatNo: 160,
      note: null,
      receipt,
    });
    expect(created.ok).toBe(true);
    if (!created.ok) return;

    expect(await seatOf(expired)).toBe(0);
    const approved = await approveRegistrationRequest(
      created.data.id,
      { end: "2027-01-20" },
      { amount: 500000, paidOn: "2026-12-22", note: null },
      admin,
    );
    expect(approved.ok).toBe(true);
    expect(await seatOf(newcomer)).toBe(160);
  });
});
