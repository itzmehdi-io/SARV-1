import { env } from "~/.server/env";
import {
  isFutureLocalDateTime,
  localTimeString,
  zonedDateTimeToUtcIso,
} from "~/shared/date";
import type { AdminSessionUser } from "~/shared/types";
import { getSettings } from "../settings";
import { logAudit } from "../audit";
import { getBasicStudent, loadStudentState, publishStudentRow } from "./common";

export async function adminCreateAttendance(
  input: {
    studentId: string;
    date: string;
    entryTime: string;
    exitTime?: string;
  },
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  if (input.entryTime === "24:00") {
    return { ok: false, error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد." };
  }
  const settings = await getSettings();
  const student = await getBasicStudent(input.studentId);
  if (!student) return { ok: false, error: "عضو پیدا نشد." };
  if (!student.isActive) {
    return { ok: false, error: "این عضو غیرفعال است." };
  }

  const state = await loadStudentState(input.studentId, input.date);
  let slot: number;
  if (!state.entry1) {
    slot = 1;
  } else if (!state.exit1) {
    return {
      ok: false,
      error: "برای این عضو یک ورود بدون خروج ثبت شده است؛ ابتدا خروج را ثبت یا اصلاح کنید.",
    };
  } else if (!state.entry2) {
    slot = 2;
  } else if (!state.exit2) {
    return {
      ok: false,
      error: "برای این عضو یک ورود بدون خروج ثبت شده است؛ ابتدا خروج را ثبت یا اصلاح کنید.",
    };
  } else {
    return {
      ok: false,
      error: "برای این عضو حداکثر ورود و خروج روزانه ثبت شده است.",
    };
  }

  const existing = await env.DB.prepare(
    "SELECT slot FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = ?",
  )
    .bind(input.studentId, input.date, slot)
    .first<{ slot: number }>();
  if (existing) {
    return { ok: false, error: "برای این مرحله قبلاً رکورد ثبت شده است." };
  }

  if (slot === 2) {
    const slot1 = await env.DB.prepare(
      "SELECT entry_at, exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(input.studentId, input.date)
      .first<{ entry_at: string; exit_at: string | null }>();
    if (!slot1 || !slot1.exit_at) {
      return {
        ok: false,
        error: "پیش از ثبت ورود مجدد، ابتدا خروج قبلی را ثبت کنید.",
      };
    }
  }

  const now = new Date();
  // "Now" is resolved from the server clock, never from the browser's. The
  // selected date is still honored, so a manual record for an earlier day gets
  // the current clock time on that day.
  const entryTime = input.entryTime || localTimeString(now, settings.timezone);
  const entryIso = zonedDateTimeToUtcIso(
    input.date,
    entryTime,
    settings.timezone,
  );
  const exitIso = input.exitTime
    ? zonedDateTimeToUtcIso(input.date, input.exitTime, settings.timezone)
    : null;

  // Admin entries can be recorded for any day and outside working hours, but a
  // timestamp later than the server clock would poison present/minutes stats.
  if (
    isFutureLocalDateTime(input.date, entryTime, settings.timezone, now) ||
    (input.exitTime &&
      isFutureLocalDateTime(input.date, input.exitTime, settings.timezone, now))
  ) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
    };
  }

  if (exitIso && exitIso <= entryIso) {
    return { ok: false, error: "ساعت خروج باید بعد از ساعت ورود باشد." };
  }

  if (slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT entry_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(input.studentId, input.date)
      .first<{ entry_at: string }>();
    if (slot2 && (!exitIso || slot2.entry_at <= exitIso)) {
      return {
        ok: false,
        error: "زمان‌ها با رکورد ثبت‌شده تداخل دارند.",
      };
    }
  }

  if (slot === 2) {
    const slot1 = await env.DB.prepare(
      "SELECT exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(input.studentId, input.date)
      .first<{ exit_at: string | null }>();
    if (slot1?.exit_at && entryIso <= slot1.exit_at) {
      return { ok: false, error: "ورود مجدد باید بعد از خروج قبلی باشد." };
    }
  }

  const id = crypto.randomUUID();
  const nowIso = now.toISOString();
  try {
    await env.DB.prepare(
      `INSERT INTO attendance_sessions
     (id, student_id, local_date, slot, entry_at, exit_at, entry_source, exit_source, created_by, updated_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'admin', ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      input.studentId,
      input.date,
      slot,
      entryIso,
      exitIso,
      exitIso ? "admin" : null,
      admin.adminId,
      admin.adminId,
        nowIso,
        nowIso,
      )
      .run();
  } catch (error) {
    if (String(error).includes("attendance_sessions")) {
      return {
        ok: false,
        error: "برای این عضو در این روز رکوردی ثبت شده است؛ صفحه را تازه کنید.",
      };
    }
    throw error;
  }

  await logAudit({
    actor: admin,
    action: "attendance.create",
    targetType: "attendance",
    targetId: id,
    after: { ...input, entryTime, entryIso, exitIso },
    ip,
  });
  await publishStudentRow(input.studentId, input.date);
  return { ok: true, id };
}

export async function adminUpdateAttendance(
  input: {
    id: string;
    entryTime: string;
    exitTime?: string;
    /** Stamp the exit with the server's current camp-local time. */
    exitNow?: boolean;
  },
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; studentId: string; date: string } | { ok: false; error: string }> {
  if (input.entryTime === "24:00") {
    return { ok: false, error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد." };
  }
  const settings = await getSettings();
  const row = await env.DB.prepare(
    "SELECT id, student_id, local_date, slot, entry_at, exit_at, exit_source FROM attendance_sessions WHERE id = ?",
  )
    .bind(input.id)
    .first<{
      id: string;
      student_id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      exit_source: string | null;
    }>();
  if (!row) return { ok: false, error: "رکورد پیدا نشد." };

  const now = new Date();
  const exitTime = input.exitNow
    ? localTimeString(now, settings.timezone)
    : input.exitTime;
  const entryIso = zonedDateTimeToUtcIso(
    row.local_date,
    input.entryTime,
    settings.timezone,
  );
  const exitIso = exitTime
    ? zonedDateTimeToUtcIso(row.local_date, exitTime, settings.timezone)
    : null;

  // Historical records are already in the past and stay editable; only the
  // timestamps that would move into the future are rejected.
  if (
    isFutureLocalDateTime(
      row.local_date,
      input.entryTime,
      settings.timezone,
      now,
    ) ||
    (exitTime &&
      isFutureLocalDateTime(
        row.local_date,
        exitTime,
        settings.timezone,
        now,
      ))
  ) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
    };
  }

  if (exitIso && exitIso <= entryIso) {
    return { ok: false, error: "ساعت خروج باید بعد از ساعت ورود باشد." };
  }

  if (row.slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT entry_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(row.student_id, row.local_date)
      .first<{ entry_at: string }>();
    if (slot2) {
      if (!exitIso) {
        return {
          ok: false,
          error: "برای این ورود، خروج ثبت نشده است؛ ابتدا خروج را ثبت کنید.",
        };
      }
      if (slot2.entry_at <= exitIso) {
        return {
          ok: false,
          error: "زمان‌ها با رکورد بعدی تداخل دارند.",
        };
      }
    }
  } else {
    const slot1 = await env.DB.prepare(
      "SELECT exit_at FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 1",
    )
      .bind(row.student_id, row.local_date)
      .first<{ exit_at: string | null }>();
    if (!slot1?.exit_at || entryIso <= slot1.exit_at) {
      return { ok: false, error: "ورود مجدد باید بعد از خروج قبلی باشد." };
    }
  }

  const nowIso = now.toISOString();
  const updated = await env.DB.prepare(
    `UPDATE attendance_sessions
     SET entry_at = ?, exit_at = ?, exit_source = ?,
         entry_status = 'approved', exit_status = ?,
         updated_by = ?, updated_at = ?
     WHERE id = ?`,
  )
    .bind(
      entryIso,
      exitIso,
      exitIso ? row.exit_source ?? "admin" : null,
      exitIso ? "approved" : null,
      admin.adminId,
      nowIso,
      row.id,
    )
    .run();
  if ((updated.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "رکورد پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.update",
    targetType: "attendance",
    targetId: row.id,
    before: { entryAt: row.entry_at, exitAt: row.exit_at },
    after: { entryAt: entryIso, exitAt: exitIso },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true, studentId: row.student_id, date: row.local_date };
}

export async function adminDeleteAttendance(
  id: string,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const row = await env.DB.prepare(
    "SELECT id, student_id, local_date, slot, entry_at, exit_at FROM attendance_sessions WHERE id = ?",
  )
    .bind(id)
    .first<{
      id: string;
      student_id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
    }>();
  if (!row) return { ok: false, error: "رکورد پیدا نشد." };

  if (row.slot === 1) {
    const slot2 = await env.DB.prepare(
      "SELECT id FROM attendance_sessions WHERE student_id = ? AND local_date = ? AND slot = 2",
    )
      .bind(row.student_id, row.local_date)
      .first<{ id: string }>();
    if (slot2) {
      return {
        ok: false,
        error:
          "ابتدا رکورد ورود مجدد (نوبت دوم) را حذف کنید؛ حذف نوبت اول به‌تنهایی وضعیت روز را ناسازگار می‌کند.",
      };
    }
  }

  const deleted = await env.DB.prepare(
    "DELETE FROM attendance_sessions WHERE id = ?",
  )
    .bind(id)
    .run();
  if ((deleted.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "رکورد پیدا نشد؛ شاید هم‌زمان حذف شده باشد." };
  }

  await logAudit({
    actor: admin,
    action: "attendance.delete",
    targetType: "attendance",
    targetId: id,
    before: {
      studentId: row.student_id,
      date: row.local_date,
      slot: row.slot,
      entryAt: row.entry_at,
      exitAt: row.exit_at,
    },
    ip,
  });
  await publishStudentRow(row.student_id, row.local_date);
  return { ok: true };
}
