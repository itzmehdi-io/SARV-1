import { env } from "~/.server/env";
import type {
  PendingPunch,
  PunchAction,
  AdminSessionUser,
} from "~/shared/types";
import { logAudit } from "../audit";
import { publishStudentRow } from "./common";

function punchActionFor(
  slot: number,
  kind: "entry" | "exit",
): PunchAction {
  if (slot === 1) return kind === "entry" ? "entry1" : "exit1";
  return kind === "entry" ? "entry2" : "exit2";
}

type PendingRow = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status: string;
  exit_status: string | null;
  updated_at: string;
  first_name: string;
  last_name: string;
  seat_no: number;
};

type PunchRow = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status: string;
  exit_status: string | null;
};

/**
 * Pending punches up to and including `date` (callers pass today). The bound
 * is `<=`, not `=`: a punch nobody reviewed on its own day must stay in the
 * admin's list, badge and counts the next morning instead of vanishing —
 * approving it late is what puts its minutes back into the reports.
 * Oldest first, so a backlog is cleared in the order it was created.
 */
export async function listPendingPunches(
  date: string,
): Promise<PendingPunch[]> {
  const result = await env.DB.prepare(
    `SELECT a.id, a.student_id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.entry_status, a.exit_status, a.updated_at,
            s.first_name, s.last_name, s.seat_no
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date <= ?
       AND (a.entry_status = 'pending' OR a.exit_status = 'pending')
     ORDER BY a.local_date, a.updated_at, s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<PendingRow>();

  return result.results.map((row) => {
    // A row can hold at most one pending punch: the state machine only offers the
    // next action, so an entry is accepted before its exit can be requested.
    const action =
      row.entry_status === "pending"
        ? punchActionFor(row.slot, "entry")
        : punchActionFor(row.slot, "exit");
    return {
      id: row.id,
      studentId: row.student_id,
      localDate: row.local_date,
      action,
      at: action.startsWith("entry") ? row.entry_at : row.exit_at ?? row.entry_at,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
      requestedAt: row.updated_at,
    };
  });
}

/** Same `<= date` window as {@link listPendingPunches}, so badge == list. */
export async function getPendingPunchCount(date: string): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS total FROM attendance_sessions
     WHERE local_date <= ? AND (entry_status = 'pending' OR exit_status = 'pending')`,
  )
    .bind(date)
    .first<{ total: number }>();
  return row?.total ?? 0;
}

export async function approvePunch(
  id: string,
  action: PunchAction,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    `SELECT id, student_id, local_date, slot, entry_at, exit_at,
            entry_status, exit_status
     FROM attendance_sessions WHERE id = ?`,
  )
    .bind(id)
    .first<PunchRow>();

  if (!row) return { ok: false, error: "رکورد حضور پیدا نشد." };

  const expected = punchActionFor(row.slot, action.startsWith("entry") ? "entry" : "exit");
  if (expected !== action) {
    return { ok: false, error: "این عمل با مرحله رکورد هم‌خوانی ندارد." };
  }

  const isEntry = action.startsWith("entry");
  if (isEntry ? row.entry_status !== "pending" : row.exit_status !== "pending") {
    return { ok: false, error: "این مرحله در انتظار تایید نیست." };
  }

  const nowIso = new Date().toISOString();
  const sql = isEntry
    ? `UPDATE attendance_sessions SET entry_status = 'approved', updated_by = ?, updated_at = ?
       WHERE id = ? AND entry_status = 'pending'`
    : `UPDATE attendance_sessions SET exit_status = 'approved', updated_by = ?, updated_at = ?
       WHERE id = ? AND exit_status = 'pending'`;
  const result = await env.DB.prepare(sql)
    .bind(admin.adminId, nowIso, id)
    .run();
  if ((result.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.approve",
    targetType: "attendance",
    targetId: id,
    before: { action, status: "pending" },
    after: { action, status: "approved" },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}

export async function rejectPunch(
  id: string,
  action: PunchAction,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    `SELECT id, student_id, local_date, slot, entry_at, exit_at,
            entry_status, exit_status
     FROM attendance_sessions WHERE id = ?`,
  )
    .bind(id)
    .first<PunchRow>();

  if (!row) return { ok: false, error: "رکورد حضور پیدا نشد." };

  const expected = punchActionFor(row.slot, action.startsWith("entry") ? "entry" : "exit");
  if (expected !== action) {
    return { ok: false, error: "این عمل با مرحله رکورد هم‌خوانی ندارد." };
  }

  const isEntry = action.startsWith("entry");
  if (isEntry ? row.entry_status !== "pending" : row.exit_status !== "pending") {
    return { ok: false, error: "این مرحله در انتظار تایید نیست." };
  }

  // A rejected entry removes the whole slot row (it has no exit yet); a rejected
  // exit clears the exit fields so the member can punch again in order.
  const nowIso = new Date().toISOString();
  if (isEntry) {
    const result = await env.DB.prepare(
      `DELETE FROM attendance_sessions WHERE id = ? AND entry_status = 'pending'`,
    )
      .bind(id)
      .run();
    if ((result.meta?.changes ?? 0) === 0) {
      return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
    }
  } else {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = NULL, exit_source = NULL, exit_status = NULL,
           updated_by = ?, updated_at = ?
       WHERE id = ? AND exit_status = 'pending'`,
    )
      .bind(admin.adminId, nowIso, id)
      .run();
    if ((result.meta?.changes ?? 0) === 0) {
      return { ok: false, error: "این مرحله دیگر در انتظار تایید نیست." };
    }
  }

  await logAudit({
    actor: admin,
    action: "attendance.reject",
    targetType: "attendance",
    targetId: id,
    before: { action, status: "pending" },
    after: { action, status: "rejected" },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}
