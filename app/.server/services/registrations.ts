import { env } from "~/.server/env";
import type {
  AdminSessionUser,
  MembershipSnapshot,
  RegistrationRequestDetail,
  RegistrationRequestKind,
  RegistrationRequestListItem,
  RegistrationRequestStatus,
} from "~/shared/types";
import { SEAT_NUMBERS, hallForSeat } from "~/shared/seat-layout";
import { localDateString } from "~/shared/date";
import { logAudit } from "./audit";
import { getStudent } from "./students";
import { getSettings } from "./settings";
import { releaseExpiredSeats } from "./membership-seats";
import type { SqliteDb } from "../db/sqlite";

export type RegistrationResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; field?: string };

export type ReceiptInput = {
  mime: string;
  size: number;
  name: string;
  /** Base64-encoded image bytes. */
  data: string;
};

type RequestRow = {
  id: string;
  student_id: string;
  kind: string;
  seat_no: number;
  note: string | null;
  status: string;
  admin_note: string | null;
  membership_start: string | null;
  membership_end: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
  updated_at: string;
  first_name: string;
  last_name: string;
  national_id: string;
  current_seat_no: number;
  has_receipt: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidDateString(value: string): boolean {
  if (!DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  if (y < 1900 || y > 2100) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

function mapRequest(row: RequestRow): RegistrationRequestListItem {
  return {
    id: row.id,
    studentId: row.student_id,
    firstName: row.first_name,
    lastName: row.last_name,
    nationalId: row.national_id,
    seatNo: row.seat_no,
    currentSeatNo: row.current_seat_no,
    kind: row.kind as RegistrationRequestKind,
    status: row.status as RegistrationRequestStatus,
    note: row.note,
    adminNote: row.admin_note,
    hasReceipt: Boolean(row.has_receipt),
    membershipStart: row.membership_start,
    membershipEnd: row.membership_end,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    reviewedAt: row.reviewed_at,
  };
}

/** Seats that are not free to request: approved seats plus pending requests. */
export async function getTakenSeats(
  excludeStudentId?: string,
): Promise<number[]> {
  await releaseExpiredSeats();
  const active = await env.DB.prepare(
    `SELECT seat_no FROM students
     WHERE is_active = 1 AND seat_no > 0 ${excludeStudentId ? "AND id <> ?" : ""}`,
  )
    .bind(...(excludeStudentId ? [excludeStudentId] : []))
    .all<{ seat_no: number }>();
  const pending = await env.DB.prepare(
    `SELECT seat_no FROM registration_requests
     WHERE status = 'pending' ${excludeStudentId ? "AND student_id <> ?" : ""}`,
  )
    .bind(...(excludeStudentId ? [excludeStudentId] : []))
    .all<{ seat_no: number }>();
  return [
    ...new Set(
      [...active.results, ...pending.results].map((row) => row.seat_no),
    ),
  ].sort((a, b) => a - b);
}

export async function isSeatAvailable(
  seatNo: number,
  excludeStudentId?: string,
): Promise<boolean> {
  const taken = await getTakenSeats(excludeStudentId);
  return !taken.includes(seatNo);
}

/**
 * Approval-time seat check: only an active member actually holding the seat
 * blocks approval. Other *pending* requests for the same seat must not —
 * otherwise two pending requests for one seat deadlock each other and
 * neither can ever be approved.
 */
export async function isSeatFreeForApproval(
  seatNo: number,
  excludeStudentId: string,
): Promise<boolean> {
  await releaseExpiredSeats();
  const holder = await env.DB.prepare(
    "SELECT id FROM students WHERE is_active = 1 AND seat_no = ? AND id <> ? LIMIT 1",
  )
    .bind(seatNo, excludeStudentId)
    .first<{ id: string }>();
  return !holder;
}

export async function getPendingRequestCount(): Promise<number> {
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS total FROM registration_requests WHERE status = 'pending'",
  ).first<{ total: number }>();
  return row?.total ?? 0;
}

/** Whether this member already has a request waiting for admin review. */
export async function hasPendingRegistration(
  studentId: string,
): Promise<boolean> {
  const row = await env.DB.prepare(
    `SELECT 1 AS found FROM registration_requests
     WHERE student_id = ? AND status = 'pending' LIMIT 1`,
  )
    .bind(studentId)
    .first<{ found: number }>();
  return Boolean(row);
}

export type RegistrationRequestFilters = {
  status?: RegistrationRequestStatus | "all";
  studentId?: string;
  page?: number;
  pageSize?: number;
};

function requestWhere(filters: RegistrationRequestFilters): {
  sql: string;
  params: string[];
} {
  const where: string[] = ["1 = 1"];
  const params: string[] = [];
  if (filters.status && filters.status !== "all") {
    where.push("r.status = ?");
    params.push(filters.status);
  }
  if (filters.studentId) {
    where.push("r.student_id = ?");
    params.push(filters.studentId);
  }
  return { sql: where.join(" AND "), params };
}

const REQUEST_SELECT = `SELECT r.id, r.student_id, r.kind, r.seat_no, r.note, r.status, r.admin_note,
        r.membership_start, r.membership_end, r.reviewed_by, r.reviewed_at,
        r.created_at, r.updated_at,
        s.first_name, s.last_name, s.national_id, s.seat_no AS current_seat_no,
        (SELECT 1 FROM receipt_files f WHERE f.request_id = r.id) AS has_receipt
 FROM registration_requests r
 JOIN students s ON s.id = r.student_id`;

const REQUEST_ORDER = `ORDER BY CASE r.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,
        r.created_at DESC`;

export async function listRegistrationRequests(
  filters: RegistrationRequestFilters = {},
): Promise<RegistrationRequestListItem[]> {
  const { sql, params } = requestWhere(filters);
  const result = await env.DB.prepare(
    `${REQUEST_SELECT} WHERE ${sql} ${REQUEST_ORDER} LIMIT 200`,
  )
    .bind(...params)
    .all<RequestRow>();
  return result.results.map(mapRequest);
}

/** Paginated variant used by the admin requests list. */
export async function listRegistrationRequestsPage(
  filters: RegistrationRequestFilters = {},
): Promise<{
  requests: RegistrationRequestListItem[];
  total: number;
  page: number;
  pageSize: number;
  pages: number;
}> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(50, Math.max(5, Math.floor(filters.pageSize ?? 20)));
  const { sql, params } = requestWhere(filters);
  const count = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM registration_requests r WHERE ${sql}`,
  )
    .bind(...params)
    .first<{ total: number }>();
  const total = count?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pages);
  const result = await env.DB.prepare(
    `${REQUEST_SELECT} WHERE ${sql} ${REQUEST_ORDER} LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, (safePage - 1) * pageSize)
    .all<RequestRow>();
  return {
    requests: result.results.map(mapRequest),
    total,
    page: safePage,
    pageSize,
    pages,
  };
}

export async function getRegistrationRequest(
  id: string,
): Promise<RegistrationRequestDetail | null> {
  const row = await env.DB.prepare(
    `SELECT r.id, r.student_id, r.kind, r.seat_no, r.note, r.status, r.admin_note,
            r.membership_start, r.membership_end, r.reviewed_by, r.reviewed_at,
            r.created_at, r.updated_at,
            s.first_name, s.last_name, s.national_id, s.phone, s.grade, s.school,
            s.seat_no AS current_seat_no,
            CASE WHEN f.request_id IS NULL THEN 0 ELSE 1 END AS has_receipt,
            f.mime AS receipt_mime, f.size AS receipt_size, f.file_name AS receipt_name
     FROM registration_requests r
     JOIN students s ON s.id = r.student_id
     LEFT JOIN receipt_files f ON f.request_id = r.id
     WHERE r.id = ?`,
  )
    .bind(id)
    .first<RequestRow & {
      phone: string | null;
      grade: string | null;
      school: string | null;
      receipt_mime: string | null;
      receipt_size: number | null;
      receipt_name: string | null;
    }>();
  if (!row) return null;
  return {
    ...mapRequest(row),
    phone: row.phone,
    grade: row.grade,
    school: row.school,
    receiptMime: row.receipt_mime,
    receiptSize: row.receipt_size,
    receiptName: row.receipt_name,
    reviewedBy: row.reviewed_by,
  };
}

export async function getMembership(
  studentId: string,
): Promise<MembershipSnapshot | null> {
  const row = await env.DB.prepare(
    `SELECT seat_no, membership_start, membership_end, card_token
     FROM students WHERE id = ?`,
  )
    .bind(studentId)
    .first<{
      seat_no: number;
      membership_start: string | null;
      membership_end: string | null;
      card_token: string | null;
    }>();
  if (!row) return null;
  return {
    seatNo: row.seat_no,
    start: row.membership_start,
    end: row.membership_end,
    cardToken: row.card_token,
  };
}

export async function createRegistrationRequest(
  input: {
    studentId: string;
    seatNo: number;
    note: string | null;
    receipt: ReceiptInput;
  },
  ip?: string,
): Promise<RegistrationResult<{ id: string }>> {
  await releaseExpiredSeats();
  const student = await getStudent(input.studentId);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };
  if (!student.isActive) {
    return { ok: false, error: "حساب شما غیرفعال است." };
  }

  // Members can only request an existing seat in one of the three study halls.
  // Olympiad seats and numbers outside the workbook are admin-only.
  if (!SEAT_NUMBERS.includes(input.seatNo)) {
    return {
      ok: false,
      error: "فقط شماره صندلی‌های موجود در نقشه سالن‌ها قابل درخواست است.",
      field: "seatNo",
    };
  }
  if (
    hallForSeat(input.seatNo) === "olympiad" &&
    input.seatNo !== student.seatNo
  ) {
    return {
      ok: false,
      error: "صندلی سالن المپیاد فقط توسط مدیر قابل اختصاص است.",
      field: "seatNo",
    };
  }

  const settings = await getSettings();
  const requestedHall = hallForSeat(input.seatNo);
  if (
    requestedHall &&
    settings.disabledSeatHalls.includes(requestedHall) &&
    input.seatNo !== student.seatNo
  ) {
    return {
      ok: false,
      error: "انتخاب صندلی در این سالن موقتاً توسط مدیر محدود شده است.",
      field: "seatNo",
    };
  }

  const pending = await env.DB.prepare(
    "SELECT id FROM registration_requests WHERE student_id = ? AND status = 'pending' LIMIT 1",
  )
    .bind(input.studentId)
    .first<{ id: string }>();
  if (pending) {
    return {
      ok: false,
      error: "شما یک درخواست در انتظار بررسی دارید. تا تعیین وضعیت آن صبر کنید.",
    };
  }

  if (!(await isSeatAvailable(input.seatNo, input.studentId))) {
    return {
      ok: false,
      error: "این شماره صندلی اکنون رزرو شده است. صندلی دیگری انتخاب کنید.",
      field: "seatNo",
    };
  }

  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  const kind: RegistrationRequestKind =
    student.seatNo > 0 || student.membershipEnd ? "renew" : "new";

  try {
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO registration_requests
         (id, student_id, kind, seat_no, note, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).bind(
        id,
        input.studentId,
        kind,
        input.seatNo,
        input.note,
        now,
        now,
      ),
      env.DB.prepare(
        `INSERT INTO receipt_files
         (request_id, mime, size, file_name, data, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).bind(
        id,
        input.receipt.mime,
        input.receipt.size,
        input.receipt.name,
        input.receipt.data,
        now,
      ),
    ]);
  } catch (error) {
    console.error("createRegistrationRequest failed", error);
    const message = String(error);
    if (
      message.includes("registration_requests_pending_uq") ||
      message.includes("UNIQUE constraint failed")
    ) {
      return {
        ok: false,
        error: "شما یک درخواست در انتظار بررسی دارید. تا تعیین وضعیت آن صبر کنید.",
      };
    }
    return {
      ok: false,
      error: "ثبت درخواست با خطا مواجه شد. حجم تصویر را کمتر کنید و دوباره تلاش کنید.",
    };
  }

  await logAudit({
    actor: {
      role: "student",
      studentId: input.studentId,
      username: student.nationalId,
      displayName: `${student.firstName} ${student.lastName}`,
    },
    action: "registration.create",
    targetType: "registration_request",
    targetId: id,
    after: { seatNo: input.seatNo, kind },
    ip,
  });

  return { ok: true, data: { id } };
}

function randomDigits(length: number): string {
  let out = "";
  while (out.length < length) {
    const bytes = crypto.getRandomValues(new Uint8Array(length));
    for (const byte of bytes) {
      // Rejection sampling keeps every digit equally likely.
      if (byte < 250 && out.length < length) out += String(byte % 10);
    }
  }
  return out;
}

export function generateCardToken(): string {
  return randomDigits(24);
}

/**
 * Returns the permanent card token, creating one the first time a member with
 * an approved seat opens their card. Legacy members (created before cards
 * existed) get their token here too.
 */
export async function ensureCardToken(
  studentId: string,
): Promise<string | null> {
  const row = await env.DB.prepare(
    "SELECT seat_no, card_token FROM students WHERE id = ?",
  )
    .bind(studentId)
    .first<{ seat_no: number; card_token: string | null }>();
  if (!row) return null;
  if (row.card_token) return row.card_token;
  if (row.seat_no <= 0) return null;

  const token = generateCardToken();
  await env.DB.prepare(
    "UPDATE students SET card_token = ?, updated_at = ? WHERE id = ? AND card_token IS NULL",
  )
    .bind(token, new Date().toISOString(), studentId)
    .run();

  const after = await env.DB.prepare(
    "SELECT card_token FROM students WHERE id = ?",
  )
    .bind(studentId)
    .first<{ card_token: string | null }>();
  return after?.card_token ?? token;
}

/**
 * Issues a brand-new card token for an admin. The old token is overwritten in
 * the same row, so every previously printed card and `/pass/:token` link stops
 * working immediately. `students.card_token` has a unique index; a very
 * unlikely collision is retried with another random token.
 */
export async function regenerateCardToken(
  studentId: string,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; token: string } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    "SELECT seat_no, card_token FROM students WHERE id = ?",
  )
    .bind(studentId)
    .first<{ seat_no: number; card_token: string | null }>();
  if (!row) return { ok: false, error: "عضو پیدا نشد." };
  if (row.seat_no <= 0) {
    return {
      ok: false,
      error: "برای این عضو صندلی تعیین نشده است؛ ابتدا صندلی را مشخص کنید.",
    };
  }

  const nowIso = new Date().toISOString();
  let token: string | null = null;
  for (let attempt = 0; attempt < 5 && !token; attempt += 1) {
    const candidate = generateCardToken();
    try {
      const result = await env.DB.prepare(
        "UPDATE students SET card_token = ?, updated_at = ? WHERE id = ?",
      )
        .bind(candidate, nowIso, studentId)
        .run();
      if ((result.meta?.changes ?? 0) > 0) token = candidate;
    } catch (error) {
      // The unique index can reject the (very unlikely) duplicate candidate.
      console.warn("card token collision, retrying", error);
    }
  }

  if (!token) {
    return {
      ok: false,
      error: "تولید توکن جدید ناموفق بود؛ دوباره تلاش کنید.",
    };
  }

  await logAudit({
    actor: admin,
    action: "student.card_token",
    targetType: "student",
    targetId: studentId,
    before: { tokenSuffix: row.card_token?.slice(-4) ?? null },
    after: { tokenSuffix: token.slice(-4) },
    ip,
  });
  return { ok: true, token };
}

export type ActiveCardStudent = {
  id: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
  token: string;
};

/**
 * All active, seated members with their permanent card tokens — used by the
 * bulk membership-card print sheet. Legacy members who never opened their card
 * receive a token here in one batch so the whole sheet can be printed at once.
 */
export async function listActiveCardStudents(): Promise<ActiveCardStudent[]> {
  const rows = await env.DB.prepare(
    `SELECT id, national_id, first_name, last_name, seat_no, grade, school,
            membership_start, membership_end, card_token
     FROM students
     WHERE is_active = 1 AND seat_no > 0
     ORDER BY seat_no`,
  ).all<{
    id: string;
    national_id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
    grade: string | null;
    school: string | null;
    membership_start: string | null;
    membership_end: string | null;
    card_token: string | null;
  }>();

  const newTokens = new Map<string, string>();
  const updates = [];
  const now = new Date().toISOString();
  for (const row of rows.results) {
    if (row.card_token) continue;
    const token = generateCardToken();
    newTokens.set(row.id, token);
    updates.push(
      env.DB.prepare(
        "UPDATE students SET card_token = ?, updated_at = ? WHERE id = ? AND card_token IS NULL",
      ).bind(token, now, row.id),
    );
  }
  if (updates.length > 0) {
    await env.DB.batch(updates);
    // Re-read the stored tokens: a concurrent ensureCardToken may have won
    // the race for a row, in which case our generated token was never stored
    // and printing it would produce a dead card.
    const stored = await env.DB.prepare(
      "SELECT id, card_token FROM students WHERE is_active = 1 AND seat_no > 0",
    ).all<{ id: string; card_token: string | null }>();
    const storedById = new Map(stored.results.map((r) => [r.id, r.card_token]));
    for (const row of rows.results) {
      row.card_token = storedById.get(row.id) ?? row.card_token;
    }
  }

  return rows.results
    .map((row) => ({
      id: row.id,
      firstName: row.first_name,
      lastName: row.last_name,
      nationalId: row.national_id,
      seatNo: row.seat_no,
      grade: row.grade,
      school: row.school,
      membershipStart: row.membership_start,
      membershipEnd: row.membership_end,
      token: row.card_token ?? newTokens.get(row.id) ?? "",
    }))
    .filter((student) => student.token.length > 0);
}

export async function approveRegistrationRequest(
  id: string,
  membership: { end: string },
  payment: { amount: number; paidOn: string; note: string | null },
  admin: AdminSessionUser,
  ip?: string,
): Promise<RegistrationResult<{ cardToken: string }>> {
  await releaseExpiredSeats();
  const request = await getRegistrationRequest(id);
  if (!request) return { ok: false, error: "درخواست پیدا نشد." };
  if (request.status !== "pending") {
    return { ok: false, error: "این درخواست قبلاً بررسی شده است." };
  }
  if (!isValidDateString(membership.end)) {
    return { ok: false, error: "تاریخ پایان عضویت نامعتبر است." };
  }
  if (!isValidDateString(payment.paidOn)) {
    return { ok: false, error: "تاریخ پرداخت نامعتبر است." };
  }
  if (!Number.isInteger(payment.amount) || payment.amount <= 0) {
    return { ok: false, error: "مبلغ پرداختی باید بزرگ‌تر از صفر باشد." };
  }

  if (!(await isSeatFreeForApproval(request.seatNo, request.studentId))) {
    return {
      ok: false,
      error: "این صندلی در این فاصله توسط عضو دیگری رزرو شده است. درخواست را رد کنید یا صندلی را تغییر دهید.",
    };
  }

  const student = await getStudent(request.studentId);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };
  if (!student.isActive) {
    return {
      ok: false,
      error: "این عضو غیرفعال است؛ ابتدا او را فعال کنید، بعد درخواست را تایید کنید.",
    };
  }

  // Membership is defined by its end date; the start column only records the
  // day the membership was first granted.
  const settings = await getSettings();
  const today = localDateString(new Date(), settings.timezone);
  if (membership.end < today) {
    return {
      ok: false,
      error: "تاریخ پایان عضویت نمی‌تواند در گذشته باشد.",
      field: "end",
    };
  }
  if (student.membershipEnd && membership.end < student.membershipEnd) {
    return {
      ok: false,
      error:
        "تاریخ پایان جدید از اعتبار فعلی عضو کوتاه‌تر است و عضویت او را کم می‌کند. تاریخ دیرتری انتخاب کنید.",
      field: "end",
    };
  }
  const cardToken = student.cardToken ?? generateCardToken();
  const paymentId = crypto.randomUUID();
  const now = new Date().toISOString();

  // Claim the request and apply the consequences (seat, membership, payment)
  // in one transaction. A double click or two admins approving at once cannot
  // create a second payment, and a failure after the claim (for example a
  // seat conflict) rolls the request back to pending without a partial write.
  const claimSql = `UPDATE registration_requests
     SET status = 'approved', membership_start = COALESCE(membership_start, ?),
         membership_end = ?, admin_note = ?, reviewed_by = ?, reviewed_at = ?,
         updated_at = ?
     WHERE id = ? AND status = 'pending'`;
  const claimParams = [
    today,
    membership.end,
    request.adminNote,
    admin.displayName,
    now,
    now,
    id,
  ] as const;
  const studentSql = `UPDATE students
     SET seat_no = ?, membership_start = COALESCE(membership_start, ?),
         membership_end = ?, card_token = COALESCE(card_token, ?),
         updated_at = ?
     WHERE id = ?`;
  const studentParams = [
    request.seatNo,
    today,
    membership.end,
    cardToken,
    now,
    request.studentId,
  ] as const;
  const paymentSql = `INSERT INTO payments (id, student_id, amount, paid_on, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`;
  const paymentParams = [
    paymentId,
    request.studentId,
    payment.amount,
    payment.paidOn,
    payment.note,
    admin.adminId,
    now,
  ] as const;

  let claimed = false;
  try {
    const raw = (env.DB as SqliteDb).raw;
    if (raw) {
      const transaction = raw.transaction(() => {
        const claim = raw.prepare(claimSql).run(...claimParams);
        if (Number(claim.changes) === 0) return 0;
        const updated = raw.prepare(studentSql).run(...studentParams);
        if (Number(updated.changes) === 0) {
          throw new Error("student row missing during approval");
        }
        raw.prepare(paymentSql).run(...paymentParams);
        return 1;
      });
      claimed = transaction() === 1;
    } else {
      // Fallback for a non-SQLite D1 binding: guard the dependent writes on the
      // claim's new state and run them in one batch.
      const results = await env.DB.batch([
        env.DB.prepare(claimSql).bind(...claimParams),
        env.DB.prepare(
          `${studentSql} AND EXISTS (SELECT 1 FROM registration_requests WHERE id = ? AND status = 'approved' AND reviewed_at = ?)`,
        ).bind(...studentParams, id, now),
        env.DB.prepare(
          `INSERT INTO payments (id, student_id, amount, paid_on, note, created_by, created_at)
           SELECT ?, ?, ?, ?, ?, ?, ?
           WHERE EXISTS (SELECT 1 FROM registration_requests WHERE id = ? AND status = 'approved' AND reviewed_at = ?)`,
        ).bind(...paymentParams, id, now),
      ]);
      claimed = (results[0]?.meta?.changes ?? 0) > 0;
    }
  } catch (error) {
    console.error("approveRegistrationRequest failed", error);
    const message = String(error);
    if (
      message.includes("students.seat_no") ||
      message.includes("students_seat_active_uq")
    ) {
      return {
        ok: false,
        error:
          "این صندلی در این فاصله توسط عضو دیگری رزرو شده است. درخواست را رد کنید یا صندلی را تغییر دهید.",
      };
    }
    return {
      ok: false,
      error: "تایید درخواست با خطا مواجه شد. دوباره تلاش کنید.",
    };
  }

  if (!claimed) {
    return { ok: false, error: "این درخواست قبلاً بررسی شده است." };
  }

  await logAudit({
    actor: admin,
    action: "registration.approve",
    targetType: "registration_request",
    targetId: id,
    before: { status: request.status, seatNo: request.seatNo },
    after: {
      status: "approved",
      membershipEnd: membership.end,
      cardTokenSuffix: cardToken.slice(-4),
      paymentId,
      payment,
    },
    ip,
  });

  return { ok: true, data: { cardToken } };
}

export async function rejectRegistrationRequest(
  id: string,
  note: string,
  admin: AdminSessionUser,
  ip?: string,
): Promise<RegistrationResult> {
  const request = await getRegistrationRequest(id);
  if (!request) return { ok: false, error: "درخواست پیدا نشد." };
  if (request.status !== "pending") {
    return { ok: false, error: "این درخواست قبلاً بررسی شده است." };
  }
  const trimmed = note.trim();
  if (trimmed.length < 3) {
    return {
      ok: false,
      error: "برای رد درخواست، توضیح کوتاهی بنویسید.",
      field: "adminNote",
    };
  }

  const now = new Date().toISOString();
  const rejected = await env.DB.prepare(
    `UPDATE registration_requests
     SET status = 'rejected', admin_note = ?, reviewed_by = ?, reviewed_at = ?, updated_at = ?
     WHERE id = ? AND status = 'pending'`,
  )
    .bind(trimmed, admin.displayName, now, now, id)
    .run();
  if ((rejected.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "این درخواست قبلاً بررسی شده است." };
  }

  await logAudit({
    actor: admin,
    action: "registration.reject",
    targetType: "registration_request",
    targetId: id,
    before: { status: request.status },
    after: { status: "rejected", note: trimmed },
    ip,
  });

  return { ok: true, data: undefined };
}

export async function cancelRegistrationRequest(
  id: string,
  studentId: string,
  ip?: string,
): Promise<RegistrationResult> {
  const request = await getRegistrationRequest(id);
  if (!request || request.studentId !== studentId) {
    return { ok: false, error: "درخواست پیدا نشد." };
  }
  if (request.status !== "pending") {
    return { ok: false, error: "فقط درخواست در انتظار بررسی قابل لغو است." };
  }

  const now = new Date().toISOString();
  const cancelled = await env.DB.prepare(
    "UPDATE registration_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND status = 'pending'",
  )
    .bind(now, id)
    .run();
  if ((cancelled.meta?.changes ?? 0) === 0) {
    return {
      ok: false,
      error: "این درخواست دیگر قابل لغو نیست؛ وضعیت آن تغییر کرده است.",
    };
  }
  await env.DB.prepare("DELETE FROM receipt_files WHERE request_id = ?")
    .bind(id)
    .run();

  await logAudit({
    actor: {
      role: "student",
      studentId,
      username: request.nationalId,
      displayName: `${request.firstName} ${request.lastName}`,
    },
    action: "registration.cancel",
    targetType: "registration_request",
    targetId: id,
    ip,
  });

  return { ok: true, data: undefined };
}

export async function updateStudentMembership(
  studentId: string,
  membership: { end: string },
  admin: AdminSessionUser,
  ip?: string,
): Promise<RegistrationResult<{ cardToken: string }>> {
  if (!isValidDateString(membership.end)) {
    return { ok: false, error: "تاریخ پایان عضویت نامعتبر است." };
  }

  const student = await getStudent(studentId);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };
  if (!student.isActive || student.seatNo <= 0) {
    return {
      ok: false,
      error: "برای عضو غیرفعال یا بدون صندلی نمی‌توان اعتبار عضویت تعیین کرد.",
    };
  }

  const settings = await getSettings();
  const today = localDateString(new Date(), settings.timezone);
  if (membership.end < today) {
    return { ok: false, error: "تاریخ پایان عضویت نمی‌تواند در گذشته باشد." };
  }
  // Extending is unrestricted; shortening would silently revoke paid days, so
  // an admin must wait or use the request flow's same rule. (Kept in sync
  // with approveRegistrationRequest.)
  if (student.membershipEnd && membership.end < student.membershipEnd) {
    return {
      ok: false,
      error:
        "تاریخ پایان جدید از اعتبار فعلی عضو کوتاه‌تر است و عضویت او را کم می‌کند. تاریخ دیرتری انتخاب کنید.",
    };
  }
  const cardToken = student.cardToken ?? generateCardToken();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE students
     SET membership_start = COALESCE(membership_start, ?), membership_end = ?,
         card_token = COALESCE(card_token, ?), updated_at = ?
     WHERE id = ?`,
  )
    .bind(today, membership.end, cardToken, now, studentId)
    .run();

  await logAudit({
    actor: admin,
    action: "student.membership",
    targetType: "student",
    targetId: studentId,
    before: {
      membershipStart: student.membershipStart,
      membershipEnd: student.membershipEnd,
    },
    after: { membershipEnd: membership.end, cardTokenSuffix: cardToken.slice(-4) },
    ip,
  });

  return { ok: true, data: { cardToken } };
}

export async function getReceipt(requestId: string): Promise<{
  mime: string;
  size: number;
  name: string | null;
  data: string;
} | null> {
  const row = await env.DB.prepare(
    "SELECT mime, size, file_name, data FROM receipt_files WHERE request_id = ?",
  )
    .bind(requestId)
    .first<{
      mime: string;
      size: number;
      file_name: string | null;
      data: string;
    }>();
  if (!row) return null;
  return {
    mime: row.mime,
    size: row.size,
    name: row.file_name,
    data: row.data,
  };
}

export type CardStudent = {
  id: string;
  firstName: string;
  lastName: string;
  nationalId: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  membershipStart: string | null;
  membershipEnd: string | null;
  cardToken: string;
};

export async function getStudentByCardToken(
  token: string,
): Promise<CardStudent | null> {
  if (!/^[0-9]{16,40}$/.test(token)) return null;
  const row = await env.DB.prepare(
    `SELECT id, first_name, last_name, national_id, seat_no, grade, school,
            membership_start, membership_end, card_token, is_active
     FROM students WHERE card_token = ?`,
  )
    .bind(token)
    .first<{
      id: string;
      first_name: string;
      last_name: string;
      national_id: string;
      seat_no: number;
      grade: string | null;
      school: string | null;
      membership_start: string | null;
      membership_end: string | null;
      card_token: string;
      is_active: number;
    }>();
  if (!row || !row.is_active) return null;
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    nationalId: row.national_id,
    seatNo: row.seat_no,
    grade: row.grade,
    school: row.school,
    membershipStart: row.membership_start,
    membershipEnd: row.membership_end,
    cardToken: row.card_token,
  };
}
