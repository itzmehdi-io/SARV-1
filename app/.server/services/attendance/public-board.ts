import { env } from "~/.server/env";
import { localDateString } from "~/shared/date";
import type { PublicAttendanceRow } from "~/shared/types";
import { buildState, stateToPublicRow } from "~/shared/attendance";
import { getSettings } from "../settings";
import {
  autoCloseExpiredSessions,
  publishStudentRow,
  sortKeyOf,
  toSlotRows,
} from "./common";

export async function loadPublicRows(
  date: string,
): Promise<PublicAttendanceRow[]> {
  await autoCloseExpiredSessions();
  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.name_sort_key,
            a.slot, a.entry_at, a.exit_at, a.entry_status, a.exit_status
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE a.local_date = ? AND a.entry_at IS NOT NULL AND a.entry_status = 'approved' AND s.is_active = 1
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      name_sort_key: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      entry_status: string;
      exit_status: string | null;
    }>();

  const map = new Map<
    string,
    {
      ref: string;
      firstName: string;
      lastName: string;
      seatNo: number;
      sortKey: string;
      rows: Array<{
        slot: number;
        entry_at: string;
        exit_at: string | null;
        entry_status: string;
        exit_status: string | null;
      }>;
    }
  >();

  for (const row of result.results) {
    let entry = map.get(row.id);
    if (!entry) {
      entry = {
        ref: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        seatNo: row.seat_no,
        sortKey: row.name_sort_key,
        rows: [],
      };
      map.set(row.id, entry);
    }
    entry.rows.push(row);
  }

  const rows: PublicAttendanceRow[] = [];
  for (const entry of map.values()) {
    const state = buildState(toSlotRows(entry.rows));
    // The public list shows everyone who recorded an approved entry today,
    // including members who have already left. Presence is counted separately.
    if (!state.entry1) continue;
    rows.push(
      stateToPublicRow(
        {
          ref: entry.ref,
          firstName: entry.firstName,
          lastName: entry.lastName,
          seatNo: entry.seatNo,
          sortKey: entry.sortKey,
        },
        state,
      ),
    );
  }

  return rows.sort((a, b) => sortKeyOf(a).localeCompare(sortKeyOf(b)));
}

export async function getPublicPayload() {
  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);
  return {
    date,
    timeZone: settings.timezone,
    campName: settings.campName,
    // The public-board toggle is a privacy gate, not just a display switch:
    // when it is off the rows are not served to anyone through public paths.
    rows: settings.showPublicAttendance ? await loadPublicRows(date) : [],
  };
}

export async function refreshPublicRowForToday(
  studentId: string,
): Promise<void> {
  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);
  await publishStudentRow(studentId, date);
}
