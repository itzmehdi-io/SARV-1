/**
 * Builds a throwaway database for the Playwright suite (see playwright.config.ts).
 *
 *   DATABASE_PATH=e2e/.tmp/e2e.db PASSWORD_ENCRYPTION_KEY=... node scripts/seed-e2e.ts
 *
 * The target path must look like an e2e database and must never be the real
 * `data/camp-attendance.db`: the script deletes and recreates the file. The
 * credentials and IDs the tests need are written next to it as `seed.json`.
 */
import {
  chmodSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, resolve } from "node:path";
import { openSqlite } from "../app/.server/db/sqlite.ts";
import { migrate } from "../app/.server/db/migrate.ts";
import { hashPassword } from "../app/.server/password.ts";
import { encryptSecret } from "../app/.server/password-vault.ts";

const configured = process.env.DATABASE_PATH;
if (!configured || configured === ":memory:" || !/e2e/i.test(configured)) {
  console.error(
    "seed-e2e: refusing to run. Set DATABASE_PATH to an e2e path such as e2e/.tmp/e2e.db.",
  );
  process.exit(1);
}

const path = resolve(process.cwd(), configured);
mkdirSync(dirname(path), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) {
  rmSync(`${path}${suffix}`, { force: true });
}

const db = openSqlite({ path });
await migrate(db);

const now = new Date();
const iso = (date: Date) => date.toISOString();
const day = (offset: number) =>
  new Date(now.getTime() + offset * 86_400_000).toISOString().slice(0, 10);

const today = day(0);
const membershipStart = day(-30);
const membershipEnd = day(60);

const ADMIN = { username: "e2e-admin", password: "E2eAdmin#2026" };
const DEVELOPER_ADMIN = { username: "e2e-dev", password: "E2eDev#2026" };
const MANAGER_ADMIN = { username: "e2e-manager", password: "E2eManager#2026" };
const MEMBER_A = {
  username: "0010000001",
  password: "0010000001",
  firstName: "علی",
  lastName: "آزمون",
  seatNo: 11,
  token: "900000000000000001",
};
const MEMBER_B = {
  username: "0010000002",
  password: "0010000002",
  firstName: "سارا",
  lastName: "نمونه",
  seatNo: 12,
  token: "900000000000000002",
};
const MEMBER_C = {
  username: "0010000003",
  password: "0010000003",
  firstName: "مریم",
  lastName: "درخواست",
  seatNo: 0,
  token: null as string | null,
};

const MEMBER_D = {
  username: "0010000004",
  password: "0010000004",
  firstName: "رضا",
  lastName: "در انتظار",
  seatNo: 14,
  token: "900000000000000004",
};
const MEMBER_E = {
  username: "0010000005",
  password: "0010000005",
  firstName: "عضو",
  lastName: "منقضی",
  seatNo: 15,
  token: "900000000000000005",
};

const adminId = "e2e-admin-1";
const developerId = "e2e-developer-1";
const managerId = "e2e-manager-1";
const requestId = "e2e-request-1";

const settings: Array<[string, string]> = [
  ["camp_name", "کمپ تست سرو"],
  ["timezone", "UTC"],
  ["org_name", "سازمان آزمون"],
  ["payment_card_number", "6104331234567890"],
  ["payment_card_holder", "سرو آزمون"],
  ["payment_sheba", "IR430120000000000000000001"],
  ["student_session_days", "7"],
  ["admin_session_hours", "24"],
  ["require_attendance_approval", "false"],
  ["show_public_attendance", "true"],
  ["show_public_seats", "true"],
  ["work_hours", JSON.stringify(
    Object.fromEntries(
      ["sat", "sun", "mon", "tue", "wed", "thu", "fri"].map((key) => [
        key,
        { enabled: true, start: "00:00", end: "23:59" },
      ]),
    ),
  )],
];
for (const [key, value] of settings) {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    )
    .bind(key, value, iso(now))
    .run();
}

async function seedAdmin(input: {
  id: string;
  username: string;
  password: string;
  displayName: string;
  legacyRole: string;
  roles: string[];
}) {
  await db
    .prepare(
      `INSERT INTO admins
         (id, username, display_name, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, ?, 1, ?)`,
    )
    .bind(
      input.id,
      input.username,
      input.displayName,
      await hashPassword(input.password),
      input.legacyRole,
      iso(now),
    )
    .run();
  for (const role of input.roles) {
    await db
      .prepare(
        `INSERT INTO admin_roles (admin_id, role, assigned_at)
         VALUES (?, ?, ?)`,
      )
      .bind(input.id, role, iso(now))
      .run();
  }
}

await seedAdmin({
  id: adminId,
  ...ADMIN,
  displayName: "مدیر آزمون",
  legacyRole: "owner",
  roles: ["owner"],
});
await seedAdmin({
  id: developerId,
  ...DEVELOPER_ADMIN,
  displayName: "توسعه‌دهنده آزمون",
  legacyRole: "developer",
  roles: ["developer"],
});
await seedAdmin({
  id: managerId,
  ...MANAGER_ADMIN,
  displayName: "مدیر چندنقشه",
  legacyRole: "admin",
  roles: ["مدیر", "مراقب"],
});

async function seedMember(
  input: typeof MEMBER_A | typeof MEMBER_C,
  nationalId: string,
  seatNo: number,
  token: string | null,
) {
  const id = `e2e-student-${nationalId}`;
  await db
    .prepare(
      `INSERT INTO students
         (id, national_id, first_name, last_name, name_norm, name_sort_key,
          phone, grade, school, seat_no, is_active, created_at, updated_at,
          card_token, membership_start, membership_end)
       VALUES (?, ?, ?, ?, ?, ?, '09120000000', 'دهم', 'دبیرستان آزمون',
               ?, 1, ?, ?, ?, ?, ?)`,
    )
    .bind(
      id,
      nationalId,
      input.firstName,
      input.lastName,
      `${input.firstName} ${input.lastName}`,
      input.lastName,
      seatNo,
      iso(now),
      iso(now),
      token,
      seatNo > 0 ? membershipStart : null,
      seatNo > 0 ? membershipEnd : null,
    )
    .run();
  const passwordHash = await hashPassword(input.password);
  await db
    .prepare(
      `INSERT INTO student_accounts
         (student_id, username, password_hash, password_secret,
          is_default_password, password_changed_at)
       VALUES (?, ?, ?, ?, 1, ?)`,
    )
    .bind(
      id,
      input.username,
      passwordHash,
      encryptSecret(input.password),
      iso(now),
    )
    .run();
  return id;
}

const studentA = await seedMember(MEMBER_A, "0010000001", 11, MEMBER_A.token);
const studentB = await seedMember(MEMBER_B, "0010000002", 12, MEMBER_B.token);
const studentC = await seedMember(MEMBER_C, "0010000003", 0, null);
const studentD = await seedMember(MEMBER_D, "0010000004", 14, MEMBER_D.token);
const studentE = await seedMember(MEMBER_E, "0010000005", 15, MEMBER_E.token);
// Expired membership: used to verify the expired locked-dashboard wording.
await db
  .prepare(
    "UPDATE students SET membership_start = ?, membership_end = ? WHERE id = ?",
  )
  .bind(day(-60), day(-1), studentE)
  .run();

// Pending seat request with a tiny valid PNG receipt for the approval flow.
await db
  .prepare(
    `INSERT INTO registration_requests
       (id, student_id, kind, seat_no, note, status, created_at, updated_at)
     VALUES (?, ?, 'new', 13, 'درخواست آزمون', 'pending', ?, ?)`,
  )
  .bind(requestId, studentC, iso(now), iso(now))
  .run();
const receiptPng =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
await db
  .prepare(
    `INSERT INTO receipt_files (request_id, mime, size, file_name, data, created_at)
     VALUES (?, 'image/png', ?, 'receipt.png', ?, ?)`,
  )
  .bind(
    requestId,
    Buffer.from(receiptPng, "base64").length,
    receiptPng,
    iso(now),
  )
  .run();

// Paid history so payments and reports have rows from the first load.
await db
  .prepare(
    `INSERT INTO payments
       (id, student_id, amount, paid_on, note, created_by, created_at)
     VALUES ('e2e-payment-1', ?, 1500000, ?, 'شهریه آزمون', ?, ?)`,
  )
  .bind(studentA, day(-1), adminId, iso(now))
  .run();

async function seedSession(
  id: string,
  studentId: string,
  date: string,
  entryAt: string,
  exitAt: string | null,
) {
  await db
    .prepare(
      `INSERT INTO attendance_sessions
         (id, student_id, local_date, slot, entry_at, exit_at, entry_source,
          exit_source, entry_status, exit_status, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, 'self', ?, 'approved', ?, ?, ?)`,
    )
    .bind(
      id,
      studentId,
      date,
      entryAt,
      exitAt,
      exitAt ? "self" : null,
      exitAt ? "approved" : null,
      iso(now),
      iso(now),
    )
    .run();
}

await seedSession(
  "e2e-att-1",
  studentA,
  day(-1),
  `${day(-1)}T08:00:00.000Z`,
  `${day(-1)}T10:30:00.000Z`,
);
await seedSession(
  "e2e-att-2",
  studentA,
  day(-2),
  `${day(-2)}T08:05:00.000Z`,
  `${day(-2)}T09:30:00.000Z`,
);
await seedSession(
  "e2e-att-3",
  studentB,
  day(-1),
  `${day(-1)}T09:00:00.000Z`,
  `${day(-1)}T12:00:00.000Z`,
);
// Member D self-punched entry today and it is still pending approval; the
// web scanner test approves it by scanning the card.
await db
  .prepare(
    `INSERT INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, exit_at, entry_source,
        exit_source, entry_status, exit_status, created_at, updated_at)
     VALUES ('e2e-att-pending', ?, ?, 1, ?, NULL, 'self', NULL, 'pending', NULL, ?, ?)`,
  )
  .bind(studentD, today, `${today}T08:00:00.000Z`, iso(now), iso(now))
  .run();

// Start today's open session at UTC midnight: the scanner spec records its
// exit at the current clock, and any fixed later hour (e.g. 08:00Z) would be
// in the future during the first hours of the UTC day.
await seedSession(
  "e2e-att-4",
  studentB,
  today,
  `${today}T00:00:00.000Z`,
  null,
);

// A technical issue report filed from the member account menu. It stays
// invisible in the support ticket queues and is only reachable by developers.
const technicalReportId = "e2e-technical-1";
const technicalReportSubject = "گزارش فنی آزمون";
const technicalReportBody = "توضیح گزارش فنی آزمایشی";
await db
  .prepare(
    `INSERT INTO technical_reports
       (id, code, reporter_role, reporter_id, reporter_name, subject, status,
        created_at, updated_at, closed_at, reporter_read_at, developer_read_at)
     VALUES (?, '1001', 'student', ?, ?, ?, 'open', ?, ?, NULL, ?, NULL)`,
  )
  .bind(
    technicalReportId,
    studentA,
    `${MEMBER_A.firstName} ${MEMBER_A.lastName}`,
    technicalReportSubject,
    iso(now),
    iso(now),
    iso(now),
  )
  .run();
await db
  .prepare(
    `INSERT INTO technical_report_messages
       (id, report_id, sender_role, sender_name, body, created_at)
     VALUES ('e2e-technical-message-1', ?, 'reporter', ?, ?, ?)`,
  )
  .bind(
    technicalReportId,
    `${MEMBER_A.firstName} ${MEMBER_A.lastName}`,
    technicalReportBody,
    iso(now),
  )
  .run();

const seed = {
  admin: { ...ADMIN, id: adminId },
  developer: { ...DEVELOPER_ADMIN, id: developerId },
  manager: { ...MANAGER_ADMIN, id: managerId },
  technicalReport: {
    id: technicalReportId,
    subject: technicalReportSubject,
    body: technicalReportBody,
  },
  members: {
    a: { ...MEMBER_A, id: studentA },
    b: { ...MEMBER_B, id: studentB },
    c: { ...MEMBER_C, id: studentC },
    d: { ...MEMBER_D, id: studentD },
    e: { ...MEMBER_E, id: studentE },
  },
  requestId,
  today,
};
const seedPath = resolve(dirname(path), "seed.json");
writeFileSync(seedPath, JSON.stringify(seed, null, 2), "utf8");
try {
  chmodSync(seedPath, 0o600);
} catch {
  // chmod is a no-op on some Windows filesystems.
}

db.raw.close();
console.log(`seed-e2e: ready (${path})`);
