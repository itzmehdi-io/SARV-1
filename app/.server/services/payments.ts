import { env } from "~/.server/env";
import type { AdminSessionUser, PaymentListItem } from "~/shared/types";
import { logAudit } from "./audit";
import { searchLikePattern } from "~/shared/persian";
import type { ServiceResult } from "./students";

export type PaymentFilters = {
  q?: string;
  studentId?: string;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
};

export async function listPayments(filters: PaymentFilters): Promise<{
  rows: PaymentListItem[];
  total: number;
  sum: number;
  page: number;
  pageSize: number;
  pages: number;
}> {
  const page = Math.max(1, Math.floor(filters.page ?? 1));
  const pageSize = Math.min(200, Math.max(5, Math.floor(filters.pageSize ?? 30)));
  const where: string[] = ["1 = 1"];
  const params: Array<string | number> = [];

  if (filters.studentId) {
    where.push("p.student_id = ?");
    params.push(filters.studentId);
  }
  const q = filters.q?.trim();
  if (q) {
    const like = searchLikePattern(q);
    where.push(
      "(s.name_norm LIKE ? ESCAPE '\\' OR s.national_id LIKE ? ESCAPE '\\' OR CAST(s.seat_no AS TEXT) LIKE ? ESCAPE '\\')",
    );
    params.push(like, like, like);
  }
  if (filters.from) {
    where.push("p.paid_on >= ?");
    params.push(filters.from);
  }
  if (filters.to) {
    where.push("p.paid_on <= ?");
    params.push(filters.to);
  }

  const whereSql = where.join(" AND ");

  const aggregate = await env.DB.prepare(
    `SELECT COUNT(*) AS total, COALESCE(SUM(p.amount), 0) AS sum
     FROM payments p JOIN students s ON s.id = p.student_id
     WHERE ${whereSql}`,
  )
    .bind(...params)
    .first<{ total: number; sum: number }>();

  const result = await env.DB.prepare(
    `SELECT p.id, p.student_id, p.amount, p.paid_on, p.note, p.created_at,
            s.first_name, s.last_name, s.seat_no
     FROM payments p
     JOIN students s ON s.id = p.student_id
     WHERE ${whereSql}
     ORDER BY p.paid_on DESC, p.created_at DESC
     LIMIT ? OFFSET ?`,
  )
    .bind(...params, pageSize, (page - 1) * pageSize)
    .all<{
      id: string;
      student_id: string;
      amount: number;
      paid_on: string;
      note: string | null;
      created_at: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  const total = aggregate?.total ?? 0;

  return {
    total,
    sum: aggregate?.sum ?? 0,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    rows: result.results.map((row) => ({
      id: row.id,
      studentId: row.student_id,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
      amount: row.amount,
      paidOn: row.paid_on,
      note: row.note,
      createdAt: row.created_at,
    })),
  };
}

export async function getStudentPayments(
  studentId: string,
): Promise<PaymentListItem[]> {
  const result = await env.DB.prepare(
    `SELECT p.id, p.student_id, p.amount, p.paid_on, p.note, p.created_at,
            s.first_name, s.last_name, s.seat_no
     FROM payments p JOIN students s ON s.id = p.student_id
     WHERE p.student_id = ?
     ORDER BY p.paid_on DESC, p.created_at DESC`,
  )
    .bind(studentId)
    .all<{
      id: string;
      student_id: string;
      amount: number;
      paid_on: string;
      note: string | null;
      created_at: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  return result.results.map((row) => ({
    id: row.id,
    studentId: row.student_id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    amount: row.amount,
    paidOn: row.paid_on,
    note: row.note,
    createdAt: row.created_at,
  }));
}

export async function createPayment(
  input: {
    studentId: string;
    amount: number;
    paidOn: string;
    note: string | null;
  },
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult<{ id: string }>> {
  const student = await env.DB.prepare(
    "SELECT id, is_active FROM students WHERE id = ?",
  )
    .bind(input.studentId)
    .first<{ id: string; is_active: number }>();
  if (!student) return { ok: false, error: "عضو پیدا نشد." };

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO payments (id, student_id, amount, paid_on, note, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.studentId,
      input.amount,
      input.paidOn,
      input.note,
      actor.adminId,
      now,
    )
    .run();

  await logAudit({
    actor,
    action: "payment.create",
    targetType: "payment",
    targetId: id,
    after: input,
    ip,
  });

  return { ok: true, data: { id } };
}

export async function updatePayment(
  id: string,
  input: { amount: number; paidOn: string; note: string | null },
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult<{ id: string }>> {
  const before = await env.DB.prepare(
    "SELECT id, student_id, amount, paid_on, note FROM payments WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      student_id: string;
      amount: number;
      paid_on: string;
      note: string | null;
    }>();
  if (!before) return { ok: false, error: "پرداخت پیدا نشد." };

  const updated = await env.DB.prepare(
    "UPDATE payments SET amount = ?, paid_on = ?, note = ? WHERE id = ?",
  )
    .bind(input.amount, input.paidOn, input.note, id)
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "پرداخت پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor,
    action: "payment.update",
    targetType: "payment",
    targetId: id,
    before,
    after: input,
    ip,
  });

  return { ok: true, data: { id } };
}

export async function deletePayment(
  id: string,
  actor: AdminSessionUser,
  ip?: string,
): Promise<ServiceResult> {
  const before = await env.DB.prepare(
    "SELECT id, student_id, amount, paid_on, note FROM payments WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      student_id: string;
      amount: number;
      paid_on: string;
      note: string | null;
    }>();
  if (!before) return { ok: false, error: "پرداخت پیدا نشد." };

  const deleted = await env.DB.prepare("DELETE FROM payments WHERE id = ?")
    .bind(id)
    .run();
  if ((deleted.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "پرداخت پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor,
    action: "payment.delete",
    targetType: "payment",
    targetId: id,
    before,
    ip,
  });

  return { ok: true, data: undefined };
}
