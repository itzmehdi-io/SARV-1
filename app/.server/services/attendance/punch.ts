import { env } from "~/.server/env";
import {
  isFutureLocalDateTime,
  localDateString,
  localTimeString,
  zonedDateTimeToUtcIso,
} from "~/shared/date";
import { clockToMinutes } from "~/shared/time";
import type {
  AdminSessionUser,
  AttendanceState,
  PunchAction,
} from "~/shared/types";
import { ACTION_ORDER, isWithinWorkHours } from "~/shared/attendance";
import { getSettings } from "../settings";
import { logAudit } from "../audit";
import { loadStudentState, publishStudentRow, workDayFor } from "./common";

export type PunchResult = {
  state: AttendanceState;
  date: string;
  timeZone: string;
  already: boolean;
  /**
   * The member repeated an action that is still waiting for approval.
   * Nothing was written; callers say «در انتظار تأیید مدیر».
   */
  pendingApproval?: boolean;
  /**
   * An admin scan approved the member's pending punch in place, keeping the
   * original self-punched time. The scanner is definitive — same authority
   * as the admin — so this is a registered, approved punch.
   */
  approvedPending?: boolean;
};

export type PunchOptions = {
  /**
   * Set when the punch comes from an admin rather than from the member —
   * today that means the card scanner. Approval exists to double-check what
   * members record themselves; an admin recording it in front of the student
   * is already that check, so it lands approved instead of queued, and it is
   * attributed to `admin` in `entry_source`.
   */
  byAdmin?: boolean;
  /** The admin behind the scan, for audit/attribution when approving. */
  admin?: AdminSessionUser;
};

export async function punchStudent(
  studentId: string,
  action: PunchAction,
  timeInput?: string,
  options: PunchOptions = {},
): Promise<
  | { ok: true; data: PunchResult }
  | { ok: false; error: string; state: AttendanceState; date: string }
> {
  const settings = await getSettings();
  const now = new Date();
  const date = localDateString(now, settings.timezone);
  const nowIso = now.toISOString();
  const approvalStatus =
    settings.requireAttendanceApproval && !options.byAdmin
      ? "pending"
      : "approved";
  const source = options.byAdmin ? "admin" : "self";
  const id = crypto.randomUUID();

  const before = await loadStudentState(studentId, date);

  const membership = await env.DB.prepare(
    "SELECT seat_no, membership_end FROM students WHERE id = ? AND is_active = 1",
  )
    .bind(studentId)
    .first<{ seat_no: number; membership_end: string | null }>();

  if (!membership) {
    return {
      ok: false,
      error: "حساب شما فعال نیست. برای پیگیری با مدیر کمپ تماس بگیرید.",
      state: before,
      date,
    };
  }

  if (membership.membership_end && date > membership.membership_end) {
    return {
      ok: false,
      error: "اعتبار عضویت شما به پایان رسیده است. برای تمدید از بخش «ثبت نام / تمدید عضویت» اقدام کنید.",
      state: before,
      date,
    };
  }

  if (membership.seat_no <= 0) {
    return {
      ok: false,
      error: "ثبت‌نام شما هنوز تایید نشده است. پس از تایید مدیر و تعیین صندلی می‌توانید ورود و خروج ثبت کنید.",
      state: before,
      date,
    };
  }

  if (!membership.membership_end && !options.byAdmin) {
    return {
      ok: false,
      error: "اعتبار عضویت شما تعیین نشده است. برای پیگیری با مدیر کمپ تماس بگیرید.",
      state: before,
      date,
    };
  }

  // Scanner rule (Mohammad): an admin scan of a member whose self-punch is
  // pending approves that punch on the spot, at the ORIGINAL time the
  // member recorded — the scan time never replaces it. Entry and exit alike.
  if (options.byAdmin && before.pendingAction === action) {
    const slot = action === "entry1" || action === "exit1" ? 1 : 2;
    const isEntry = action.startsWith("entry");
    const row = await env.DB.prepare(
      `SELECT id FROM attendance_sessions
       WHERE student_id = ? AND local_date = ? AND slot = ?`,
    )
      .bind(studentId, date, slot)
      .first<{ id: string }>();
    if (row) {
      const sql = isEntry
        ? `UPDATE attendance_sessions
           SET entry_status = 'approved', updated_by = ?, updated_at = ?
           WHERE id = ? AND entry_status = 'pending'`
        : `UPDATE attendance_sessions
           SET exit_status = 'approved', updated_by = ?, updated_at = ?
           WHERE id = ? AND exit_status = 'pending'`;
      const result = await env.DB.prepare(sql)
        .bind(options.admin?.adminId ?? "scanner", nowIso, row.id)
        .run();
      if ((result.meta?.changes ?? 0) > 0) {
        if (options.admin) {
          await logAudit({
            actor: options.admin,
            action: "attendance.approve",
            targetType: "attendance",
            targetId: row.id,
            before: { action, status: "pending" },
            after: { action, status: "approved", via: "scanner" },
          });
        }
        await publishStudentRow(studentId, date);
        return {
          ok: true,
          data: {
            state: await loadStudentState(studentId, date),
            date,
            timeZone: settings.timezone,
            already: false,
            approvedPending: true,
          },
        };
      }
    }
  }

  if (before.nextAction !== action) {
    if (before.pendingAction && before.pendingAction !== action) {
      return {
        ok: false,
        error:
          "ثبت قبلی شما در انتظار تایید مدیر است؛ بعد از تایید می‌توانید مرحله بعدی را ثبت کنید.",
        state: before,
        date,
      };
    }
    const nextOrder = before.nextAction ? ACTION_ORDER[before.nextAction] : 5;
    if (nextOrder > ACTION_ORDER[action]) {
      return {
        ok: true,
        data: {
          state: before,
          date,
          timeZone: settings.timezone,
          already: true,
          // Member repeating their own pending action (admin scans are
          // handled above and approve it instead).
          pendingApproval: before.pendingAction === action,
        },
      };
    }
    return {
      ok: false,
      error: "این عملیات در ترتیب مجاز امروز قرار ندارد.",
      state: before,
      date,
    };
  }

  const workDay = workDayFor(settings, date);
  const currentTime = localTimeString(now, settings.timezone);
  const manual = Boolean(timeInput);
  const chosenTime = manual ? timeInput! : currentTime;
  const isEntry = action.startsWith("entry");

  if (isEntry && chosenTime === "24:00") {
    return {
      ok: false,
      error: "ساعت ورود نمی‌تواند ۲۴:۰۰ باشد.",
      state: before,
      date,
    };
  }

  // A day the camp is closed accepts no self-service punch at all — not even
  // with a manually entered time. Only an admin at the desk (byAdmin) can
  // record attendance on such a day.
  if (!options.byAdmin && !workDay.enabled) {
    return {
      ok: false,
      error: "کمپ مطالعاتی در این روز فعال نیست؛ ثبت ورود و خروج بسته است.",
      state: before,
      date,
    };
  }

  // On an active day every self-service punch must land inside the working
  // window. This applies to manual corrections as well; an admin at the desk
  // (byAdmin) is the only one exempt.
  if (!options.byAdmin) {
    const endMinutes = clockToMinutes(workDay.end);
    // An entry at closing cannot be auto-closed: its exit must be later.
    if (
      manual &&
      (!isWithinWorkHours(workDay, chosenTime) ||
        (isEntry && clockToMinutes(chosenTime) === endMinutes))
    ) {
      return {
        ok: false,
        error: isEntry
          ? `زمان ورود باید در بازه ساعت کاری امروز و پیش از پایان آن (${workDay.start} تا ${workDay.end}) باشد.`
          : `زمان ثبت باید داخل بازه ساعت کاری امروز (${workDay.start} تا ${workDay.end}) باشد.`,
        state: before,
        date,
      };
    }
    if (!manual) {
      const nowMinutes = clockToMinutes(currentTime);
      if (nowMinutes < clockToMinutes(workDay.start)) {
        return {
          ok: false,
          error: "ساعت کاری امروز هنوز شروع نشده است.",
          state: before,
          date,
        };
      }
      if (nowMinutes > endMinutes || (isEntry && nowMinutes === endMinutes)) {
        return {
          ok: false,
          error: "ساعت کاری امروز به اتمام رسیده است.",
          state: before,
          date,
        };
      }
    }
  }

  if (manual && isFutureLocalDateTime(date, chosenTime, settings.timezone, now)) {
    return {
      ok: false,
      error: "زمان ثبت نمی‌تواند بعد از زمان فعلی باشد.",
      state: before,
      date,
    };
  }

  const chosenIso = manual
    ? zonedDateTimeToUtcIso(date, chosenTime, settings.timezone)
    : nowIso;

  const previousExit = await env.DB.prepare(
    `SELECT slot, entry_at, exit_at, entry_status, exit_status FROM attendance_sessions
     WHERE student_id = ? AND local_date = ? ORDER BY slot DESC LIMIT 1`,
  )
    .bind(studentId, date)
    .first<{ slot: number; entry_at: string; exit_at: string | null }>();

  if (action === "exit1" && previousExit?.entry_at) {
    if (chosenIso <= previousExit.entry_at) {
      return {
        ok: false,
        error: "ساعت خروج باید بعد از ساعت ورود باشد.",
        state: before,
        date,
      };
    }
  }

  if (action === "entry2") {
    if (!previousExit?.exit_at) {
      return {
        ok: false,
        error: "پیش از ثبت ورود مجدد، ابتدا خروج قبلی را ثبت کنید.",
        state: before,
        date,
      };
    }
    if (chosenIso <= previousExit.exit_at) {
      return {
        ok: false,
        error: "ساعت ورود مجدد باید بعد از خروج قبلی باشد.",
        state: before,
        date,
      };
    }
  }

  if (action === "exit2" && previousExit?.entry_at) {
    if (chosenIso <= previousExit.entry_at) {
      return {
        ok: false,
        error: "ساعت خروج باید بعد از ساعت ورود باشد.",
        state: before,
        date,
      };
    }
  }

  let changes = 0;

  if (action === "entry1") {
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at)
       VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?)`,
    )
      .bind(id, studentId, date, chosenIso, source, approvalStatus, nowIso, nowIso)
      .run();
    changes = result.meta?.changes ?? 0;
  } else if (action === "exit1") {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = ?, exit_source = ?, exit_status = ?, updated_at = ?
       WHERE student_id = ? AND local_date = ? AND slot = 1
         AND entry_at IS NOT NULL AND exit_at IS NULL`,
    )
      .bind(chosenIso, source, approvalStatus, nowIso, studentId, date)
      .run();
    changes = result.meta?.changes ?? 0;
  } else if (action === "entry2") {
    const result = await env.DB.prepare(
      `INSERT OR IGNORE INTO attendance_sessions
       (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at)
       SELECT ?, ?, ?, 2, ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM attendance_sessions
         WHERE student_id = ? AND local_date = ? AND slot = 1 AND exit_at IS NOT NULL
       )`,
    )
      .bind(
        id,
        studentId,
        date,
        chosenIso,
        source,
        approvalStatus,
        nowIso,
        nowIso,
        studentId,
        date,
      )
      .run();
    changes = result.meta?.changes ?? 0;
  } else {
    const result = await env.DB.prepare(
      `UPDATE attendance_sessions
       SET exit_at = ?, exit_source = ?, exit_status = ?, updated_at = ?
       WHERE student_id = ? AND local_date = ? AND slot = 2
         AND entry_at IS NOT NULL AND exit_at IS NULL
         AND EXISTS (
           SELECT 1 FROM attendance_sessions s1
           WHERE s1.student_id = ? AND s1.local_date = ?
             AND s1.slot = 1 AND s1.exit_at IS NOT NULL
         )`,
    )
      .bind(
        chosenIso,
        source,
        approvalStatus,
        nowIso,
        studentId,
        date,
        studentId,
        date,
      )
      .run();
    changes = result.meta?.changes ?? 0;
  }

  const state = await loadStudentState(studentId, date);

  if (changes > 0) {
    await publishStudentRow(studentId, date);
    return {
      ok: true,
      data: { state, date, timeZone: settings.timezone, already: false },
    };
  }

  const nextOrder = state.nextAction ? ACTION_ORDER[state.nextAction] : 5;
  if (nextOrder > ACTION_ORDER[action]) {
    return {
      ok: true,
      data: { state, date, timeZone: settings.timezone, already: true },
    };
  }

  return {
    ok: false,
    error: "این عملیات در ترتیب مجاز امروز قرار ندارد.",
    state,
    date,
  };
}

export async function getTodayForStudent(studentId: string) {
  const settings = await getSettings();
  const now = new Date();
  const date = localDateString(now, settings.timezone);
  const state = await loadStudentState(studentId, date);
  const workDay = workDayFor(settings, date);
  const nowTime = localTimeString(now, settings.timezone);
  return {
    date,
    timeZone: settings.timezone,
    state,
    settings,
    workDay,
    nowTime,
    withinWorkHours: isWithinWorkHours(workDay, nowTime),
  };
}
