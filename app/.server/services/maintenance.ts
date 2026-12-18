import { env } from "~/.server/env";
import type { AdminSessionUser } from "~/shared/types";
import { localDateString } from "~/shared/date";
import { getSettings } from "./settings";
import { logAudit } from "./audit";
import { publishLive } from "../realtime/publish";

export type PurgeKind = "payments" | "attendance" | "students";

export async function getDataCounts(): Promise<Record<PurgeKind, number>> {
  const row = await env.DB.prepare(
    `SELECT
       (SELECT COUNT(*) FROM payments) AS payments,
       (SELECT COUNT(*) FROM attendance_sessions) AS attendance,
       (SELECT COUNT(*) FROM students) AS students`,
  ).first<{ payments: number; attendance: number; students: number }>();
  return {
    payments: row?.payments ?? 0,
    attendance: row?.attendance ?? 0,
    students: row?.students ?? 0,
  };
}

export async function purgeData(
  kind: PurgeKind,
  studentId: string | null,
  admin: AdminSessionUser,
  ip?: string,
): Promise<{ ok: true; deleted: number } | { ok: false; error: string }> {
  const settings = await getSettings();
  const date = localDateString(new Date(), settings.timezone);
  const target = studentId || null;

  if (target) {
    const student = await env.DB.prepare("SELECT id FROM students WHERE id = ?")
      .bind(target)
      .first<{ id: string }>();
    if (!student) return { ok: false, error: "عضو انتخاب‌شده پیدا نشد." };
  }

  let deleted = 0;

  if (kind === "payments") {
    const count = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM payments ${target ? "WHERE student_id = ?" : ""}`,
    )
      .bind(...(target ? [target] : []))
      .first<{ n: number }>();
    void count;
    const result = await env.DB.prepare(
      `DELETE FROM payments ${target ? "WHERE student_id = ?" : ""}`,
    )
      .bind(...(target ? [target] : []))
      .run();
    deleted = result.meta?.changes ?? 0;
  } else if (kind === "attendance") {
    const ids = await env.DB.prepare(
      `SELECT DISTINCT student_id FROM attendance_sessions ${target ? "WHERE student_id = ?" : ""}`,
    )
      .bind(...(target ? [target] : []))
      .all<{ student_id: string }>();
    const count = await env.DB.prepare(
      `SELECT COUNT(*) AS n FROM attendance_sessions ${target ? "WHERE student_id = ?" : ""}`,
    )
      .bind(...(target ? [target] : []))
      .first<{ n: number }>();
    void count;
    const result = await env.DB.prepare(
      `DELETE FROM attendance_sessions ${target ? "WHERE student_id = ?" : ""}`,
    )
      .bind(...(target ? [target] : []))
      .run();
    deleted = result.meta?.changes ?? 0;
    for (const row of ids.results) {
      await publishLive({ kind: "remove", date, ref: row.student_id });
    }
  } else {
    const count = target
      ? await env.DB.prepare("SELECT COUNT(*) AS n FROM students WHERE id = ?")
          .bind(target)
          .first<{ n: number }>()
      : await env.DB.prepare("SELECT COUNT(*) AS n FROM students").first<{
          n: number;
        }>();
    deleted = count?.n ?? 0;

    if (target) {
      await env.DB.batch([
        env.DB.prepare(
          "DELETE FROM receipt_files WHERE request_id IN (SELECT id FROM registration_requests WHERE student_id = ?)",
        ).bind(target),
        env.DB.prepare(
          "DELETE FROM registration_requests WHERE student_id = ?",
        ).bind(target),
        env.DB.prepare("DELETE FROM attendance_sessions WHERE student_id = ?").bind(target),
        env.DB.prepare("DELETE FROM payments WHERE student_id = ?").bind(target),
        env.DB.prepare("DELETE FROM student_accounts WHERE student_id = ?").bind(target),
        env.DB.prepare("DELETE FROM sessions WHERE role = 'student' AND subject_id = ?").bind(target),
        env.DB.prepare("DELETE FROM students WHERE id = ?").bind(target),
      ]);
      await publishLive({ kind: "remove", date, ref: target });
    } else {
      const rows = await env.DB.prepare(
        "SELECT DISTINCT student_id FROM attendance_sessions",
      ).all<{ student_id: string }>();
      await env.DB.batch([
        env.DB.prepare("DELETE FROM receipt_files"),
        env.DB.prepare("DELETE FROM registration_requests"),
        env.DB.prepare("DELETE FROM attendance_sessions"),
        env.DB.prepare("DELETE FROM payments"),
        env.DB.prepare("DELETE FROM student_accounts"),
        env.DB.prepare("DELETE FROM sessions WHERE role = 'student'"),
        env.DB.prepare("DELETE FROM students"),
      ]);
      for (const row of rows.results) {
        await publishLive({ kind: "remove", date, ref: row.student_id });
      }
    }
  }

  await logAudit({
    actor: admin,
    action: "data.purge",
    targetType: kind,
    targetId: target ?? "all",
    before: { kind, studentId: target, deleted },
    ip,
  });

  return { ok: true, deleted };
}
