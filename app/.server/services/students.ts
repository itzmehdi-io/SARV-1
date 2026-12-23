import { env } from "~/.server/env";
import {
  buildSortKey,
  normalizeName,
  searchLikePattern,
} from "~/shared/persian";
import type { AdminSessionUser, StudentListItem } from "~/shared/types";
import { hashPassword } from "../password";
import { decryptSecret, encryptSecret } from "../password-vault";
import { logAudit } from "./audit";
import { revokeSessionsFor } from "../session";
import { refreshPublicRowForToday } from "./attendance";
import { releaseExpiredSeats } from "./membership-seats";

export type StudentFilters = {
  q?: string;
  grade?: string;
  school?: string;
  active?: "all" | "active" | "inactive";
  page?: number;
  pageSize?: number;
};

export type StudentDetail = {
  id: string;
  nationalId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  grade: string | null;
  school: string | null;
  /** 0 when the member is registered but has no approved seat yet. */
  seatNo: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  deactivatedAt: string | null;
  username: string | null;
  isDefaultPassword: boolean;
  passwordPlain: string | null;
  lastLoginAt: string | null;
  cardToken: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
};

type StudentRow = {
  id: string;
  national_id: string;
  first_name: string;
  last_name: string;
  phone: string | null;
  grade: string | null;
  school: string | null;
  seat_no: number;
  is_active: number;
  created_at: string;
  updated_at: string;
  deactivated_at: string | null;
  username: string | null;
  is_default_password: number | null;
  password_secret: string | null;
  last_login_at: string | null;
  card_token: string | null;
  membership_start: string | null;
  membership_end: string | null;
};

export type StudentInput = {
  firstName: string;
  lastName: string;
  phone: string | null;
  grade: string | null;
  school: string | null;
  seatNo: number;
};

export type ServiceResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; field?: string };

function mapDetail(row: StudentRow): StudentDetail {
  return {
    id: row.id,
    nationalId: row.national_id,
    firstName: row.first_name,
    lastName: row.last_name,
    phone: row.phone,
    grade: row.grade,
    school: row.school,
    seatNo: row.seat_no,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    deactivatedAt: row.deactivated_at,
    username: row.username,
    isDefaultPassword: Boolean(row.is_default_password),
    // The recoverable copy is encrypted at rest (AES-256-GCM). Only the primary
    // admin's member-detail loader keeps this value; every other caller blanks
    // it before it reaches the browser.
    passwordPlain: decryptSecret(row.password_secret),
    lastLoginAt: row.last_login_at,
    cardToken: row.card_token,
    membershipStart: row.membership_start,
    membershipEnd: row.membership_end,
  };
}

export async function listStudents(filters: StudentFilters): Promise<{
  rows: StudentListItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(
    100,
    Math.max(5, Math.floor(filters.pageSize ?? 25)),
  );
  const where: string[] = ["1 = 1"];
  const params: Array<string | number> = [];

  const q = filters.q?.trim();
  if (q) {
    const like = searchLikePattern(q);
    where.push(
      "(s.name_norm LIKE ? ESCAPE '\\' OR s.national_id LIKE ? ESCAPE '\\' OR CAST(s.seat_no AS TEXT) LIKE ? ESCAPE '\\' OR s.phone LIKE ? ESCAPE '\\')",
    );
    params.push(like, like, like, like);
  }
  if (filters.grade) {
    where.push("s.grade = ?");
    params.push(filters.grade);
  }
  if (filters.school) {
    where.push("s.school = ?");
    params.push(filters.school);
  }
  if (filters.active === "active") where.push("s.is_active = 1");
  if (filters.active === "inactive") where.push("s.is_active = 0");

  const whereSql = where.join(" AND ");

  const count = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM students s WHERE ${whereSql}`,
  )
    .bind(...params)
    .first<{ total: number }>();

  const result = await env.DB.prepare(
    `WITH latest_payment AS (
       SELECT student_id, amount, paid_on
       FROM (
         SELECT student_id, amount, paid_on,
                ROW_NUMBER() OVER (
                  PARTITION BY student_id ORDER BY paid_on DESC, created_at DESC
                ) AS rn
         FROM payments
       )
       WHERE rn = 1
     )
     SELECT s.id, s.national_id, s.first_name, s.last_name, s.phone, s.grade, s.school,
            s.seat_no, s.is_active, s.created_at,
            lp.amount AS last_amount, lp.paid_on AS last_paid_on
     FROM students s
     LEFT JOIN latest_payment lp ON lp.student_id = s.id
     WHERE ${whereSql}
     ORDER BY s.name_sort_key, s.seat_no
     LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, (page - 1) * pageSize)
    .all<{
      id: string;
      national_id: string;
      first_name: string;
      last_name: string;
      phone: string | null;
      grade: string | null;
      school: string | null;
      seat_no: number;
      is_active: number;
      created_at: string;
      last_amount: number | null;
      last_paid_on: string | null;
    }>();

  const total = count?.total ?? 0;

  return {
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    rows: result.results.map((row) => ({
      id: row.id,
      nationalId: row.national_id,
      firstName: row.first_name,
      lastName: row.last_name,
      phone: row.phone,
      grade: row.grade,
      school: row.school,
      seatNo: row.seat_no,
      isActive: Boolean(row.is_active),
      createdAt: row.created_at,
      lastPayment:
        row.last_amount !== null && row.last_paid_on
          ? { amount: row.last_amount, paidOn: row.last_paid_on }
          : null,
    })),
  };
}

export async function getStudent(id: string): Promise<StudentDetail | null> {
  const row = await env.DB.prepare(
    `SELECT s.*, a.username, a.is_default_password, a.password_secret, a.last_login_at
     FROM students s
     LEFT JOIN student_accounts a ON a.student_id = s.id
     WHERE s.id = ?`,
  )
    .bind(id)
    .first<StudentRow>();
  return row ? mapDetail(row) : null;
}

export async function getStudentByNationalId(
  nationalId: string,
): Promise<StudentDetail | null> {
  const row = await env.DB.prepare(
    `SELECT s.*, a.username, a.is_default_password, a.password_secret, a.last_login_at
     FROM students s
     LEFT JOIN student_accounts a ON a.student_id = s.id
     WHERE s.national_id = ?`,
  )
    .bind(nationalId)
    .first<StudentRow>();
  return row ? mapDetail(row) : null;
}

export async function listSchools(): Promise<string[]> {
  const result = await env.DB.prepare(
    "SELECT DISTINCT school FROM students WHERE school IS NOT NULL AND school <> '' ORDER BY school",
  ).all<{ school: string }>();
  return result.results.map((row) => row.school);
}

/**
 * Every active member for the message recipient picker. Unlike `listStudents`
 * (capped at 100 rows per page for the paged table) this returns the full set,
 * so a message can be addressed to any active member, not just the first page.
 */
export async function listMessageRecipients(): Promise<
  Array<{
    id: string;
    firstName: string;
    lastName: string;
    seatNo: number;
    grade: string | null;
    isActive: boolean;
  }>
> {
  const result = await env.DB.prepare(
    `SELECT id, first_name, last_name, seat_no, grade, is_active
     FROM students
     WHERE is_active = 1
     ORDER BY name_sort_key, seat_no`,
  ).all<{
    id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
    grade: string | null;
    is_active: number;
  }>();
  return result.results.map((row) => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    grade: row.grade,
    isActive: Boolean(row.is_active),
  }));
}

/** Minimal member identity needed to open a support ticket on their behalf. */
export async function getTicketStudent(id: string): Promise<{
  id: string;
  firstName: string;
  lastName: string;
  username: string;
} | null> {
  const row = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, COALESCE(a.username, '') AS username
     FROM students s
     LEFT JOIN student_accounts a ON a.student_id = s.id
     WHERE s.id = ?`,
  )
    .bind(id)
    .first<{
      id: string;
      first_name: string;
      last_name: string;
      username: string;
    }>();
  return row
    ? {
        id: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        username: row.username,
      }
    : null;
}

export async function listStudentOptions(includeUnseated = false): Promise<
  Array<{
    id: string;
    firstName: string;
    lastName: string;
    seatNo: number;
    isActive: boolean;
  }>
> {
  const result = await env.DB.prepare(
    `SELECT id, first_name, last_name, seat_no, is_active
     FROM students ${includeUnseated ? "" : "WHERE seat_no > 0"}
     ORDER BY name_sort_key, seat_no LIMIT 500`,
  ).all<{
    id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
    is_active: number;
  }>();
  return result.results.map((row) => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    isActive: Boolean(row.is_active),
  }));
}

async function seatTaken(seatNo: number, exceptId?: string): Promise<boolean> {
  // Seat 0 means "not assigned yet"; many active members share it and it must
  // never be treated as a taken seat.
  if (seatNo <= 0) return false;
  await releaseExpiredSeats();
  const row = await env.DB.prepare(
    `SELECT id FROM students WHERE seat_no = ? AND is_active = 1 ${exceptId ? "AND id <> ?" : ""} LIMIT 1`,
  )
    .bind(...(exceptId ? [seatNo, exceptId] : [seatNo]))
    .first<{ id: string }>();
  return Boolean(row);
}

export async function createStudent(
  input: StudentInput & { nationalId: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult<{ id: string }>> {
  const existing = await getStudentByNationalId(input.nationalId);
  if (existing) {
    return {
      ok: false,
      error: "عضوی با این کد ملی قبلاً ثبت شده است.",
      field: "nationalId",
    };
  }
  if (await seatTaken(input.seatNo)) {
    return {
      ok: false,
      error: "این شماره صندلی برای یک عضو فعال ثبت شده است.",
      field: "seatNo",
    };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const nameNorm = normalizeName(`${input.firstName} ${input.lastName}`);
  const sortKey = buildSortKey(input.lastName, input.firstName);
  const passwordHash = await hashPassword(input.nationalId);
  const passwordSecret = encryptSecret(input.nationalId);

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO students
         (id, national_id, first_name, last_name, name_norm, name_sort_key, phone, grade, school,
          seat_no, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      ).bind(
        id,
        input.nationalId,
        input.firstName,
        input.lastName,
        nameNorm,
        sortKey,
        input.phone,
        input.grade,
        input.school,
        input.seatNo,
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO student_accounts
         (student_id, username, password_hash, password_secret, is_default_password)
         VALUES (?, ?, ?, ?, 1)`,
      ).bind(id, input.nationalId, passwordHash, passwordSecret),
    ]);
  } catch (error) {
    const message = String(error);
    if (message.includes("students.national_id")) {
      return {
        ok: false,
        error: "عضوی با این کد ملی قبلاً ثبت شده است.",
        field: "nationalId",
      };
    }
    if (message.includes("students.seat")) {
      return {
        ok: false,
        error: "این شماره صندلی برای یک عضو فعال ثبت شده است.",
        field: "seatNo",
      };
    }
    console.error("createStudent failed", error);
    return { ok: false, error: "ثبت عضو با خطا مواجه شد." };
  }

  await logAudit({
    actor,
    action: "student.create",
    targetType: "student",
    targetId: id,
    after: { ...input, nameNorm, sortKey },
    ip,
  });

  return { ok: true, data: { id } };
}

/**
 * Public self-registration. The account is created immediately (seat 0) so the
 * member can sign in and submit a seat + receipt for admin approval.
 */
export async function selfRegisterStudent(
  input: {
    nationalId: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    grade: string | null;
    school: string | null;
  },
  ip?: string,
): Promise<ServiceResult<{ id: string }>> {
  const existing = await getStudentByNationalId(input.nationalId);
  if (existing) {
    return {
      ok: false,
      error:
        "عضوی با این کد ملی قبلاً ثبت شده است. اگر قبلاً حساب ساخته‌اید وارد شوید.",
      field: "nationalId",
    };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const nameNorm = normalizeName(`${input.firstName} ${input.lastName}`);
  const sortKey = buildSortKey(input.lastName, input.firstName);
  const defaultPassword = input.nationalId;
  const passwordHash = await hashPassword(defaultPassword);
  const passwordSecret = encryptSecret(defaultPassword);

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO students
         (id, national_id, first_name, last_name, name_norm, name_sort_key, phone, grade, school,
          seat_no, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)`,
      ).bind(
        id,
        input.nationalId,
        input.firstName,
        input.lastName,
        nameNorm,
        sortKey,
        input.phone,
        input.grade,
        input.school,
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO student_accounts
         (student_id, username, password_hash, password_secret, is_default_password)
         VALUES (?, ?, ?, ?, 1)`,
      ).bind(id, input.nationalId, passwordHash, passwordSecret),
    ]);
  } catch (error) {
    if (String(error).includes("students.national_id")) {
      return {
        ok: false,
        error: "عضوی با این کد ملی قبلاً ثبت شده است.",
        field: "nationalId",
      };
    }
    console.error("selfRegisterStudent failed", error);
    return { ok: false, error: "ایجاد حساب با خطا مواجه شد." };
  }

  await logAudit({
    actor: {
      role: "student",
      studentId: id,
      username: input.nationalId,
      displayName: `${input.firstName} ${input.lastName}`,
    },
    action: "student.register",
    targetType: "student",
    targetId: id,
    after: { nationalId: input.nationalId, seatNo: 0 },
    ip,
  });

  return { ok: true, data: { id } };
}

export async function updateStudent(
  id: string,
  input: StudentInput,
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult> {
  const before = await getStudent(id);
  if (!before) return { ok: false, error: "عضو پیدا نشد." };

  if (
    before.isActive &&
    before.seatNo !== input.seatNo &&
    (await seatTaken(input.seatNo, id))
  ) {
    return {
      ok: false,
      error: "این شماره صندلی برای یک عضو فعال ثبت شده است.",
      field: "seatNo",
    };
  }

  const now = new Date().toISOString();
  const nameNorm = normalizeName(`${input.firstName} ${input.lastName}`);
  const sortKey = buildSortKey(input.lastName, input.firstName);

  try {
    await env.DB.prepare(
      `UPDATE students
       SET first_name = ?, last_name = ?, name_norm = ?, name_sort_key = ?,
           phone = ?, grade = ?, school = ?, seat_no = ?, updated_at = ?
       WHERE id = ?`,
    )
      .bind(
        input.firstName,
        input.lastName,
        nameNorm,
        sortKey,
        input.phone,
        input.grade,
        input.school,
        input.seatNo,
        now,
        id,
      )
      .run();
  } catch (error) {
    if (String(error).includes("students.seat")) {
      return {
        ok: false,
        error: "این شماره صندلی برای یک عضو فعال ثبت شده است.",
        field: "seatNo",
      };
    }
    console.error("updateStudent failed", error);
    return { ok: false, error: "ویرایش عضو با خطا مواجه شد." };
  }

  await logAudit({
    actor,
    action: "student.update",
    targetType: "student",
    targetId: id,
    before: {
      firstName: before.firstName,
      lastName: before.lastName,
      phone: before.phone,
      grade: before.grade,
      school: before.school,
      seatNo: before.seatNo,
    },
    after: input,
    ip,
  });

  await refreshPublicRowForToday(id);
  return { ok: true, data: undefined };
}

export async function setStudentActive(
  id: string,
  active: boolean,
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult> {
  const before = await getStudent(id);
  if (!before) return { ok: false, error: "عضو پیدا نشد." };

  if (active && !before.isActive && (await seatTaken(before.seatNo, id))) {
    return {
      ok: false,
      error:
        "شماره صندلی این عضو اکنون توسط عضو فعال دیگری استفاده می‌شود. ابتدا شماره صندلی را تغییر دهید.",
    };
  }

  const now = new Date().toISOString();
  try {
    await env.DB.prepare(
      "UPDATE students SET is_active = ?, deactivated_at = ?, updated_at = ? WHERE id = ?",
    )
      .bind(active ? 1 : 0, active ? null : now, now, id)
      .run();
  } catch (error) {
    if (
      String(error).includes("students_seat") ||
      String(error).includes("seat")
    ) {
      return {
        ok: false,
        error:
          "شماره صندلی این عضو اکنون توسط عضو فعال دیگری استفاده می‌شود. ابتدا شماره صندلی را تغییر دهید.",
      };
    }
    throw error;
  }

  if (!active) {
    await revokeSessionsFor("student", id);
  }

  await logAudit({
    actor,
    action: active ? "student.activate" : "student.deactivate",
    targetType: "student",
    targetId: id,
    before: { isActive: before.isActive },
    after: { isActive: active },
    ip,
  });

  await refreshPublicRowForToday(id);
  return { ok: true, data: undefined };
}

export async function resetStudentPassword(
  id: string,
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult> {
  const student = await getStudent(id);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };

  const passwordHash = await hashPassword(student.nationalId);
  const passwordSecret = encryptSecret(student.nationalId);
  await env.DB.prepare(
    `UPDATE student_accounts
     SET password_hash = ?, password_secret = ?, password_plain = NULL,
         is_default_password = 1, password_changed_at = NULL,
         failed_attempts = 0, locked_until = NULL
     WHERE student_id = ?`,
  )
    .bind(passwordHash, passwordSecret, id)
    .run();

  await revokeSessionsFor("student", id);

  await logAudit({
    actor,
    action: "student.reset_password",
    targetType: "student",
    targetId: id,
    ip,
  });

  return { ok: true, data: undefined };
}

export async function getStudentAttendanceDays(
  studentId: string,
): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(DISTINCT local_date) AS days
     FROM attendance_sessions
     WHERE student_id = ? AND entry_at IS NOT NULL AND entry_status = 'approved'`,
  )
    .bind(studentId)
    .first<{ days: number }>();
  return row?.days ?? 0;
}

export async function deleteStudent(
  id: string,
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult> {
  const before = await getStudent(id);
  if (!before) return { ok: false, error: "عضو پیدا نشد." };

  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM sessions WHERE role = 'student' AND subject_id = ?",
    ).bind(id),
    env.DB.prepare(
      `DELETE FROM receipt_files
       WHERE request_id IN (SELECT id FROM registration_requests WHERE student_id = ?)`,
    ).bind(id),
    env.DB.prepare(
      "DELETE FROM registration_requests WHERE student_id = ?",
    ).bind(id),
    env.DB.prepare("DELETE FROM attendance_sessions WHERE student_id = ?").bind(
      id,
    ),
    env.DB.prepare("DELETE FROM payments WHERE student_id = ?").bind(id),
    env.DB.prepare("DELETE FROM student_accounts WHERE student_id = ?").bind(
      id,
    ),
    env.DB.prepare("DELETE FROM students WHERE id = ?").bind(id),
  ]);

  await logAudit({
    actor,
    action: "student.delete",
    targetType: "student",
    targetId: id,
    before: {
      nationalId: before.nationalId,
      firstName: before.firstName,
      lastName: before.lastName,
      seatNo: before.seatNo,
    },
    ip,
  });

  await refreshPublicRowForToday(id);
  return { ok: true, data: undefined };
}
