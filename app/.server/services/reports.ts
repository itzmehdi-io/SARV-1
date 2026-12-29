import { env } from "~/.server/env";
import {
  addDaysToDateString,
  inclusiveDays,
  minutesBetween,
  weekRange,
  zonedDateTimeToUtcIso,
} from "~/shared/date";
import { buildState, type SlotRow } from "~/shared/attendance";
import type { AttendanceState, StudentSummaryRow } from "~/shared/types";
import { autoCloseExpiredSessions } from "./attendance";

export type ReportStudentRow = {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  state: AttendanceState;
  minutes: number;
  openSessions: number;
};

export type RangeDetailRow = {
  id: string;
  localDate: string;
  slot: number;
  entryAt: string;
  exitAt: string | null;
  minutes: number | null;
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};

export type PaymentReportRow = {
  id: string;
  paidOn: string;
  amount: number;
  note: string | null;
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
};

export type WeeklyAttendanceDay = {
  entry1: string | null;
  exit1: string | null;
  entry2: string | null;
  exit2: string | null;
};

export type WeeklyAttendanceMember = {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  /** Keyed by camp-local date (`YYYY-MM-DD`). Missing days are blank. */
  days: Record<string, WeeklyAttendanceDay>;
};

export type WeeklyAttendanceGrid = {
  from: string;
  to: string;
  dates: string[];
  rows: WeeklyAttendanceMember[];
};

/**
 * Member × day × slot matrix for the weekly attendance register. Each day has
 * four cells (entry/exit for two sessions); a missing or pending value is null
 * so the UI can leave that cell blank.
 */
export async function getWeeklyAttendanceGrid(
  from: string,
  to: string,
): Promise<WeeklyAttendanceGrid> {
  await autoCloseExpiredSessions();
  const dayCount = Math.max(0, Math.min(inclusiveDays(from, to), 400));
  const dates = Array.from({ length: dayCount }, (_, index) =>
    addDaysToDateString(from, index),
  );
  if (dates.length === 0) {
    return { from, to, dates: [], rows: [] };
  }

  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.name_sort_key,
            a.id AS session_id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.entry_status, a.exit_status
     FROM students s
     LEFT JOIN attendance_sessions a
       ON a.student_id = s.id
      AND a.local_date >= ? AND a.local_date <= ?
      AND a.entry_status = 'approved'
     WHERE s.is_active = 1 OR a.id IS NOT NULL
     ORDER BY s.name_sort_key, s.seat_no, a.local_date, a.slot`,
  )
    .bind(from, to)
    .all<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      name_sort_key: string;
      session_id: string | null;
      local_date: string | null;
      slot: number | null;
      entry_at: string | null;
      exit_at: string | null;
      entry_status: string | null;
      exit_status: string | null;
    }>();

  const members = new Map<string, WeeklyAttendanceMember>();
  for (const row of result.results) {
    let member = members.get(row.id);
    if (!member) {
      member = {
        studentId: row.id,
        firstName: row.first_name,
        lastName: row.last_name,
        seatNo: row.seat_no,
        days: {},
      };
      members.set(row.id, member);
    }
    if (!row.session_id || !row.local_date || !row.entry_at) continue;
    const day = (member.days[row.local_date] ??= {
      entry1: null,
      exit1: null,
      entry2: null,
      exit2: null,
    });
    const exitAt = row.exit_status === "pending" ? null : row.exit_at;
    if (row.slot === 1) {
      day.entry1 = row.entry_at;
      day.exit1 = exitAt;
    } else if (row.slot === 2) {
      day.entry2 = row.entry_at;
      day.exit2 = exitAt;
    }
  }

  return {
    from: dates[0]!,
    to: dates[dates.length - 1]!,
    dates,
    rows: [...members.values()],
  };
}

type RawStudentDay = {
  id: string;
  first_name: string;
  last_name: string;
  seat_no: number;
  grade: string | null;
  school: string | null;
  slot: number | null;
  entry_at: string | null;
  exit_at: string | null;
  entry_status: string | null;
  exit_status: string | null;
};

export async function getDailyReport(date: string): Promise<ReportStudentRow[]> {
  await autoCloseExpiredSessions();
  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.grade, s.school,
            a.slot, a.entry_at, a.exit_at, a.entry_status, a.exit_status
     FROM students s
     LEFT JOIN attendance_sessions a
       ON a.student_id = s.id AND a.local_date = ?
     WHERE s.is_active = 1 OR a.id IS NOT NULL
     ORDER BY s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(date)
    .all<RawStudentDay>();

  const map = new Map<
    string,
    {
      student: RawStudentDay;
      slots: SlotRow[];
      minutes: number;
      open: number;
    }
  >();

  for (const row of result.results) {
    let entry = map.get(row.id);
    if (!entry) {
      entry = { student: row, slots: [], minutes: 0, open: 0 };
      map.set(row.id, entry);
    }
    if (row.slot && row.entry_at) {
      // Pending self-punches are not real attendance yet: keep the minutes out
      // of the day totals and let buildState mark the member as waiting.
      const entryPending = row.entry_status === "pending";
      const exitPending = row.exit_status === "pending";
      entry.slots.push({
        slot: row.slot,
        entryAt: row.entry_at,
        exitAt: row.exit_at,
        entryStatus: entryPending ? "pending" : "approved",
        exitStatus: row.exit_at
          ? exitPending
            ? "pending"
            : "approved"
          : null,
      });
      if (!entryPending) {
        const minutes = exitPending
          ? null
          : minutesBetween(row.entry_at, row.exit_at);
        if (minutes === null) entry.open += 1;
        else entry.minutes += minutes;
      }
    }
  }

  return [...map.values()].map((entry) => ({
    studentId: entry.student.id,
    firstName: entry.student.first_name,
    lastName: entry.student.last_name,
    seatNo: entry.student.seat_no,
    grade: entry.student.grade,
    school: entry.student.school,
    state: buildState(entry.slots),
    minutes: entry.minutes,
    openSessions: entry.open,
  }));
}

export async function getAttendanceRange(
  from: string,
  to: string,
  studentId?: string,
): Promise<RangeDetailRow[]> {
  await autoCloseExpiredSessions();
  const conditions = [
    "a.local_date >= ?",
    "a.local_date <= ?",
    "a.entry_status = 'approved'",
  ];
  const params: string[] = [from, to];
  if (studentId) {
    conditions.push("a.student_id = ?");
    params.push(studentId);
  }

  const result = await env.DB.prepare(
    `SELECT a.id, a.local_date, a.slot, a.entry_at, a.exit_at,
            a.exit_status,
            s.id AS student_id, s.first_name, s.last_name, s.seat_no
     FROM attendance_sessions a
     JOIN students s ON s.id = a.student_id
     WHERE ${conditions.join(" AND ")}
     ORDER BY a.local_date, s.name_sort_key, s.seat_no, a.slot`,
  )
    .bind(...params)
    .all<{
      id: string;
      local_date: string;
      slot: number;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
      student_id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  return result.results.map((row) => {
    const exitAt = row.exit_status === "pending" ? null : row.exit_at;
    return {
      id: row.id,
      localDate: row.local_date,
      slot: row.slot,
      entryAt: row.entry_at,
      exitAt,
      minutes: minutesBetween(row.entry_at, exitAt),
      studentId: row.student_id,
      firstName: row.first_name,
      lastName: row.last_name,
      seatNo: row.seat_no,
    };
  });
}

export async function getStudentSummaries(
  from: string,
  to: string,
): Promise<StudentSummaryRow[]> {
  await autoCloseExpiredSessions();
  const students = await env.DB.prepare(
    `SELECT id, first_name, last_name, seat_no, name_sort_key, is_active
     FROM students
     ORDER BY name_sort_key, seat_no`,
  ).all<{
    id: string;
    first_name: string;
    last_name: string;
    seat_no: number;
    name_sort_key: string;
    is_active: number;
  }>();

  const sessions = await env.DB.prepare(
    `SELECT student_id, local_date, entry_at, exit_at, exit_status
     FROM attendance_sessions
     WHERE local_date >= ? AND local_date <= ?
       AND entry_status = 'approved'`,
  )
    .bind(from, to)
    .all<{
      student_id: string;
      local_date: string;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
    }>();

  const aggregates = new Map<
    string,
    { days: Set<string>; sessions: number; minutes: number; open: number }
  >();

  for (const row of sessions.results) {
    let entry = aggregates.get(row.student_id);
    if (!entry) {
      entry = { days: new Set(), sessions: 0, minutes: 0, open: 0 };
      aggregates.set(row.student_id, entry);
    }
    entry.days.add(row.local_date);
    entry.sessions += 1;
    const minutes =
      row.exit_status === "pending"
        ? null
        : minutesBetween(row.entry_at, row.exit_at);
    if (minutes === null) entry.open += 1;
    else entry.minutes += minutes;
  }

  // Inactive members keep their historical rows so summary totals reconcile
  // with the detail and payments tabs for the same range.
  return students.results
    .filter((student) => student.is_active === 1 || aggregates.has(student.id))
    .map((student) => {
    const aggregate = aggregates.get(student.id);
    return {
      studentId: student.id,
      firstName: student.first_name,
      lastName: student.last_name,
      seatNo: student.seat_no,
      days: aggregate?.days.size ?? 0,
      sessions: aggregate?.sessions ?? 0,
      minutes: aggregate?.minutes ?? 0,
      openSessions: aggregate?.open ?? 0,
    };
  });
}

export async function getPaymentsRange(
  from: string,
  to: string,
): Promise<PaymentReportRow[]> {
  const result = await env.DB.prepare(
    `SELECT p.id, p.paid_on, p.amount, p.note,
            s.id AS student_id, s.first_name, s.last_name, s.seat_no
     FROM payments p
     JOIN students s ON s.id = p.student_id
     WHERE p.paid_on >= ? AND p.paid_on <= ?
     ORDER BY p.paid_on, s.name_sort_key, s.seat_no`,
  )
    .bind(from, to)
    .all<{
      id: string;
      paid_on: string;
      amount: number;
      note: string | null;
      student_id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
    }>();

  return result.results.map((row) => ({
    id: row.id,
    paidOn: row.paid_on,
    amount: row.amount,
    note: row.note,
    studentId: row.student_id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
  }));
}

export type AbsenteeRow = {
  studentId: string;
  firstName: string;
  lastName: string;
  seatNo: number;
  grade: string | null;
  school: string | null;
  phone: string | null;
};

export type HourlyDensityBucket = {
  /** Camp-local hour, 0 to 23. */
  hour: number;
  /** Distinct members with an approved session overlapping this hour. */
  members: number;
  /** Total member-minutes inside this hour. */
  minutes: number;
};

export type WeeklyTrendPoint = {
  weekStart: string;
  weekEnd: string;
  presentMembers: number;
  sessions: number;
  minutes: number;
};

/**
 * Active, seated members with a valid membership on `date` who have not
 * recorded any punch that day. Pending self-punches count as recorded, so a
 * member waiting for approval is not reported absent; only approved entries
 * contribute to attendance reports, while any session row clears the absentee
 * list.
 */
export async function getAbsentees(date: string): Promise<AbsenteeRow[]> {
  const result = await env.DB.prepare(
    `SELECT s.id, s.first_name, s.last_name, s.seat_no, s.grade, s.school, s.phone
     FROM students s
     WHERE s.is_active = 1
       AND s.seat_no > 0
       AND (s.membership_start IS NULL OR s.membership_start <= ?)
       AND (s.membership_end IS NULL OR s.membership_end >= ?)
       AND NOT EXISTS (
         SELECT 1 FROM attendance_sessions a
         WHERE a.student_id = s.id
           AND a.local_date = ?
           AND a.entry_status IN ('approved', 'pending')
       )
     ORDER BY s.name_sort_key, s.seat_no`,
  )
    .bind(date, date, date)
    .all<{
      id: string;
      first_name: string;
      last_name: string;
      seat_no: number;
      grade: string | null;
      school: string | null;
      phone: string | null;
    }>();

  return result.results.map((row) => ({
    studentId: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    seatNo: row.seat_no,
    grade: row.grade,
    school: row.school,
    phone: row.phone,
  }));
}

/**
 * Occupancy per camp-local hour for one day, derived from the overlap of
 * approved attendance sessions with each hour boundary. Open sessions (not
 * yet exited, or with a pending exit) run until `now`, capped at the end of
 * the local day, so the current day's chart fills in as time passes.
 */
export async function getHourlyDensity(
  date: string,
  timeZone: string,
  now: Date = new Date(),
): Promise<HourlyDensityBucket[]> {
  await autoCloseExpiredSessions();
  const sessions = await env.DB.prepare(
    `SELECT student_id, entry_at, exit_at, exit_status
     FROM attendance_sessions
     WHERE local_date = ? AND entry_status = 'approved'`,
  )
    .bind(date)
    .all<{
      student_id: string;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
    }>();

  const bounds: number[] = [];
  for (let hour = 0; hour <= 24; hour += 1) {
    const boundaryDate =
      hour === 24 ? addDaysToDateString(date, 1) : date;
    const boundaryTime = `${String(hour % 24).padStart(2, "0")}:00`;
    bounds.push(
      Date.parse(zonedDateTimeToUtcIso(boundaryDate, boundaryTime, timeZone)),
    );
  }
  const dayEnd = bounds[24]!;
  const nowMs = now.getTime();
  const memberSets = Array.from({ length: 24 }, () => new Set<string>());
  const minutes = new Array<number>(24).fill(0);

  for (const row of sessions.results) {
    const start = Date.parse(row.entry_at);
    if (!Number.isFinite(start)) continue;
    const recordedExit =
      row.exit_at && row.exit_status !== "pending"
        ? Date.parse(row.exit_at)
        : Number.NaN;
    const end = Math.min(
      Number.isFinite(recordedExit) ? recordedExit : nowMs,
      dayEnd,
    );
    if (end <= start) continue;
    for (let hour = 0; hour < 24; hour += 1) {
      const overlap =
        Math.min(end, bounds[hour + 1]!) - Math.max(start, bounds[hour]!);
      if (overlap <= 0) continue;
      memberSets[hour]!.add(row.student_id);
      minutes[hour]! += overlap / 60_000;
    }
  }

  return Array.from({ length: 24 }, (_, hour) => ({
    hour,
    members: memberSets[hour]!.size,
    minutes: Math.round(minutes[hour]!),
  }));
}

/**
 * Weekly attendance trend for the `weeks` weeks (Persian week, Saturday to
 * Friday) ending with the week containing `endDate`, oldest first.
 */
export async function getWeeklyTrend(
  endDate: string,
  weeks = 8,
): Promise<WeeklyTrendPoint[]> {
  const count = Math.min(Math.max(Math.trunc(weeks) || 1, 1), 52);
  const points: WeeklyTrendPoint[] = [];
  for (let index = count - 1; index >= 0; index -= 1) {
    const anchor = addDaysToDateString(endDate, -7 * index);
    const { from, to } = weekRange(anchor);
    points.push({
      weekStart: from,
      weekEnd: to,
      presentMembers: 0,
      sessions: 0,
      minutes: 0,
    });
  }
  const first = points[0]!;
  const last = points[points.length - 1]!;
  const sessions = await env.DB.prepare(
    `SELECT student_id, local_date, entry_at, exit_at, exit_status
     FROM attendance_sessions
     WHERE local_date >= ? AND local_date <= ?
       AND entry_status = 'approved'`,
  )
    .bind(first.weekStart, last.weekEnd)
    .all<{
      student_id: string;
      local_date: string;
      entry_at: string;
      exit_at: string | null;
      exit_status: string | null;
    }>();

  const aggregates = new Map(
    points.map((point) => [
      point.weekStart,
      { members: new Set<string>(), sessions: 0, minutes: 0 },
    ]),
  );
  for (const row of sessions.results) {
    const aggregate = aggregates.get(weekRange(row.local_date).from);
    if (!aggregate) continue;
    aggregate.members.add(row.student_id);
    aggregate.sessions += 1;
    const minutes =
      row.exit_status === "pending"
        ? null
        : minutesBetween(row.entry_at, row.exit_at);
    if (minutes !== null) aggregate.minutes += minutes;
  }

  return points.map((point) => {
    const aggregate = aggregates.get(point.weekStart)!;
    return {
      ...point,
      presentMembers: aggregate.members.size,
      sessions: aggregate.sessions,
      minutes: aggregate.minutes,
    };
  });
}
