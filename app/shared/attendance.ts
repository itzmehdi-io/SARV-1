import type {
  AttendanceState,
  PublicAttendanceRow,
  PunchAction,
  WorkHoursDay,
} from "./types";
import { clockToMinutes } from "./time";

export type SlotRow = {
  slot: number;
  entryAt: string;
  exitAt: string | null;
  entryStatus?: "approved" | "pending";
  exitStatus?: "approved" | "pending" | null;
};

export const ACTION_ORDER: Record<PunchAction, number> = {
  entry1: 1,
  exit1: 2,
  entry2: 3,
  exit2: 4,
};

export const ACTION_LABELS: Record<PunchAction, string> = {
  entry1: "ورود",
  exit1: "خروج",
  entry2: "ورود",
  exit2: "خروج",
};

/** Step labels used in admin approval messages and the pending list. */
export const PUNCH_STEP_LABELS: Record<PunchAction, string> = {
  entry1: "ورود اول",
  exit1: "خروج اول",
  entry2: "ورود دوم",
  exit2: "خروج دوم",
};

/** Whether a punch is allowed inside the configured window (HH:MM, end exclusive). */
export function isWithinWorkHours(
  day: WorkHoursDay | null | undefined,
  time: string,
): boolean {
  // A day with the switch turned off has no working hours at all, so no punch
  // with the current time is allowed on that day. Manual attendance is
  // validated separately and remains available.
  if (!day?.enabled) return false;
  const minute = clockToMinutes(time);
  const start = clockToMinutes(day.start);
  const end = clockToMinutes(day.end);
  if (!Number.isFinite(minute) || !Number.isFinite(start) || !Number.isFinite(end)) {
    return false;
  }
  // 24:00 as the end boundary is minute 1440, so 23:59 is still inside.
  return minute >= start && minute < end;
}

export function buildState(rows: SlotRow[]): AttendanceState {
  const slot1 = rows.find((r) => r.slot === 1);
  const slot2 = rows.find((r) => r.slot === 2);
  const entry1 = slot1?.entryStatus === "pending" ? null : slot1?.entryAt ?? null;
  const exit1 = slot1?.exitStatus === "pending" ? null : slot1?.exitAt ?? null;
  const entry2 = slot2?.entryStatus === "pending" ? null : slot2?.entryAt ?? null;
  const exit2 = slot2?.exitStatus === "pending" ? null : slot2?.exitAt ?? null;
  const state = {
    entry1,
    exit1,
    entry2,
    exit2,
    entry1Status: slot1?.entryAt ? slot1.entryStatus ?? "approved" : null,
    exit1Status: slot1?.exitAt ? slot1.exitStatus ?? "approved" : null,
    entry2Status: slot2?.entryAt ? slot2.entryStatus ?? "approved" : null,
    exit2Status: slot2?.exitAt ? slot2.exitStatus ?? "approved" : null,
  };

  let nextAction: PunchAction | null = null;
  if (!state.entry1 && !slot1?.entryAt) nextAction = "entry1";
  else if (!state.exit1 && !slot1?.exitAt) nextAction = "exit1";
  else if (!state.entry2 && !slot2?.entryAt) nextAction = "entry2";
  else if (!state.exit2 && !slot2?.exitAt) nextAction = "exit2";

  let pendingAction: PunchAction | null = null;
  if (slot1?.entryAt && slot1.entryStatus === "pending") pendingAction = "entry1";
  else if (slot1?.exitAt && slot1.exitStatus === "pending") pendingAction = "exit1";
  else if (slot2?.entryAt && slot2.entryStatus === "pending") pendingAction = "entry2";
  else if (slot2?.exitAt && slot2.exitStatus === "pending") pendingAction = "exit2";

  return {
    ...state,
    nextAction: pendingAction ? null : nextAction,
    pendingAction,
    completed: !pendingAction && nextAction === null,
  };
}

/**
 * True only while the member is inside the camp: after an exit is recorded they
 * are no longer counted or listed as present until they enter again.
 */
export function isPresentNow(
  state: Pick<AttendanceState, "entry1" | "exit1" | "entry2" | "exit2">,
): boolean {
  // A pending entry is already masked to null by buildState, so only effective
  // (approved) punches decide presence. A pending exit therefore keeps the
  // member inside until an admin approves it.
  if (state.entry2) return !state.exit2;
  return Boolean(state.entry1) && !state.exit1;
}

export function stateToPublicRow(
  base: {
    ref: string;
    firstName: string;
    lastName: string;
    seatNo: number;
    sortKey: string;
  },
  state: AttendanceState,
): PublicAttendanceRow {
  return {
    ...base,
    entry1: state.entry1,
    exit1: state.exit1,
    entry2: state.entry2,
    exit2: state.exit2,
    entry1Status: state.entry1Status,
    exit1Status: state.exit1Status,
    entry2Status: state.entry2Status,
    exit2Status: state.exit2Status,
  };
}

export function nextActionLabel(action: PunchAction | null): string {
  return action ? ACTION_LABELS[action] : "تکمیل شده";
}
export function attendanceStatusLabel(state: AttendanceState): {
  label: string;
  tone: "complete" | "progress" | "empty";
} {
  if (state.pendingAction) return { label: "در انتظار تایید", tone: "progress" };
  if (!state.entry1) return { label: "ثبت‌نشده", tone: "empty" };
  if (state.completed) return { label: "تکمیل شده", tone: "complete" };
  return { label: "ناقص", tone: "progress" };
}
