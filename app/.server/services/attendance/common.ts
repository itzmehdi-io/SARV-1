import { env } from "~/.server/env";
import { persianWeekdayIndex } from "~/shared/date";
import { WORK_DAYS } from "~/shared/constants";
import type {
  AttendanceState,
  AppSettings,
  WorkHoursDay,
} from "~/shared/types";
import {
  buildState,
  type SlotRow,
  stateToPublicRow,
} from "~/shared/attendance";
import { publishLive } from "../../realtime/publish";

type BasicStudent = {
  id: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  sortKey: string;
  isActive: boolean;
};

export type RawAttendanceJoin = {
  id: string;
  student_id: string;
  local_date: string;
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_source: string;
  exit_source: string | null;
  entry_status: string;
  exit_status: string | null;
  first_name: string;
  last_name: string;
  seat_no: number;
  name_sort_key: string;
  is_active: number;
};

export function sortKeyOf(row: { sortKey: string; seatNo: number }): string {
  return `${row.sortKey}#${String(row.seatNo).padStart(4, "0")}`;
}

export function workDayFor(settings: AppSettings, date: string): WorkHoursDay {
  const key = WORK_DAYS[persianWeekdayIndex(date)]?.key ?? "sat";
  return (
    settings.workHours[key] ?? {
      enabled: false,
      start: "00:00",
      end: "23:59",
    }
  );
}

export function toSlotRows(rows: Array<{
  slot: number;
  entry_at: string;
  exit_at: string | null;
  entry_status?: string | null;
  exit_status?: string | null;
}>): SlotRow[] {
  return rows.map((row) => ({
    slot: row.slot,
    entryAt: row.entry_at,
    exitAt: row.exit_at,
    entryStatus: row.entry_status === "pending" ? "pending" : "approved",
    exitStatus: row.exit_at
      ? row.exit_status === "pending" ? "pending" : "approved"
      : null,
  }));
}

export async function loadStudentState(
  studentId: string,
  date: string,
): Promise<AttendanceState> {
  const rows = await env.DB.prepare(
    "SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions WHERE student_id = ? AND local_date = ? ORDER BY slot",
  )
    .bind(studentId, date)
    .all<{
      slot: number;
      entry_at: string;
      exit_at: string | null;
      entry_status: string;
      exit_status: string | null;
    }>();
  return buildState(toSlotRows(rows.results));
}

export async function getBasicStudent(
  studentId: string,
): Promise<BasicStudent | null> {
  const row = await env.DB.prepare(
    "SELECT id, first_name, last_name, seat_no, name_sort_key, is_active FROM students WHERE id = ?",
  )
    .bind(studentId)
    .first<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      name_sort_key: string;
      is_active: number;
    }>();
  if (!row) return null;
  return {
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    sortKey: row.name_sort_key,
    isActive: Boolean(row.is_active),
  };
}

export async function publishStudentRow(
  studentId: string,
  date: string,
): Promise<void> {
  const student = await getBasicStudent(studentId);
  if (!student || !student.isActive) {
    await publishLive({ kind: "remove", date, ref: studentId });
    return;
  }
  const rows = await env.DB.prepare(
    "SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions WHERE student_id = ? AND local_date = ? ORDER BY slot",
  )
    .bind(studentId, date)
    .all<{ slot: number; entry_at: string; exit_at: string | null; entry_status: string; exit_status: string | null }>();
  const state = buildState(toSlotRows(rows.results));
  if (!state.entry1) {
    await publishLive({ kind: "remove", date, ref: studentId });
    return;
  }
  await publishLive({
    kind: "upsert",
    date,
    row: stateToPublicRow(
      {
        ref: student.id,
        firstName: student.firstName,
        lastName: student.lastName,
        seatNo: student.seatNo,
        sortKey: student.sortKey,
      },
      state,
    ),
  });
}
