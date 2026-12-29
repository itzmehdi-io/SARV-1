import { env } from "~/.server/env";
import type {
  AdminSessionUser,
  SessionUser,
  StudentSessionUser,
  SupportTicket,
  SupportTicketMessage,
  SupportTicketStatus,
  TechnicalReport,
  TechnicalReportMessage,
  TechnicalReportReporterRole,
  TechnicalReportSenderRole,
} from "~/shared/types";
import { canAccessTechnicalReports } from "~/shared/admin-roles";
import {
  TECHNICAL_REPORT_CATEGORY,
  TECHNICAL_TICKET_PREFIX,
} from "~/shared/constants";
import { logAudit, type AuditActor } from "./audit";

type ReportRow = {
  id: string;
  code: string;
  reporter_role: string;
  reporter_id: string;
  reporter_name: string;
  subject: string;
  status: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  reporter_read_at: string | null;
  developer_read_at: string | null;
};

type MessageRow = {
  id: string;
  report_id: string;
  sender_role: string;
  sender_name: string;
  body: string;
  created_at: string;
};

type ReporterTicketRow = {
  id: string;
  code: string;
  reporter_name: string;
  subject: string;
  status: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  reporter_read_at: string | null;
  developer_read_at: string | null;
  seat_no: number;
};

const REPORT_SELECT = `SELECT id, code, reporter_role, reporter_id, reporter_name,
  subject, status, created_at, updated_at, closed_at,
  reporter_read_at, developer_read_at
  FROM technical_reports`;

async function withMessages(rows: ReportRow[]): Promise<TechnicalReport[]> {
  if (rows.length === 0) return [];
  const placeholders = rows.map(() => "?").join(", ");
  const result = await env.DB.prepare(
    `SELECT id, report_id, sender_role, sender_name, body, created_at
     FROM technical_report_messages
     WHERE report_id IN (${placeholders})
     ORDER BY created_at ASC, rowid ASC`,
  )
    .bind(...rows.map((row) => row.id))
    .all<MessageRow>();

  const byReport = new Map<string, TechnicalReportMessage[]>();
  for (const row of result.results) {
    const list = byReport.get(row.report_id) ?? [];
    list.push({
      id: row.id,
      senderRole: row.sender_role as TechnicalReportSenderRole,
      senderName: row.sender_name,
      body: row.body,
      createdAt: row.created_at,
    });
    byReport.set(row.report_id, list);
  }

  return rows.map((row) => ({
    id: row.id,
    code: row.code,
    reporterRole: row.reporter_role as TechnicalReportReporterRole,
    reporterId: row.reporter_id,
    reporterName: row.reporter_name,
    subject: row.subject,
    status: row.status as SupportTicketStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    reporterReadAt: row.reporter_read_at,
    developerReadAt: row.developer_read_at,
    messages: byReport.get(row.id) ?? [],
  }));
}

/**
 * Technical reports only surface in the reporter's own support ticket list
 * once a developer/owner has replied to them. Before that first reply they stay
 * private to the technical inbox, matching the «گزارش مشکل» promise.
 */
export async function listTechnicalTicketsForStudent(
  studentId: string,
): Promise<SupportTicket[]> {
  const result = await env.DB.prepare(
    `SELECT r.id, r.code, r.reporter_name, r.subject, r.status,
            r.created_at, r.updated_at, r.closed_at,
            r.reporter_read_at, r.developer_read_at, s.seat_no
     FROM technical_reports r
     JOIN students s ON s.id = r.reporter_id
     WHERE r.reporter_role = 'student'
       AND r.reporter_id = ?
       AND EXISTS (
         SELECT 1 FROM technical_report_messages m
         WHERE m.report_id = r.id AND m.sender_role = 'developer'
       )
     ORDER BY r.updated_at DESC
     LIMIT 50`,
  )
    .bind(studentId)
    .all<ReporterTicketRow>();
  if (result.results.length === 0) return [];

  const ids = result.results.map((row) => row.id);
  const placeholders = ids.map(() => "?").join(", ");
  const messageResult = await env.DB.prepare(
    `SELECT id, report_id, sender_role, sender_name, body, created_at
     FROM technical_report_messages
     WHERE report_id IN (${placeholders})
     ORDER BY created_at ASC, rowid ASC`,
  )
    .bind(...ids)
    .all<MessageRow>();

  const messagesByReport = new Map<string, SupportTicketMessage[]>();
  for (const row of messageResult.results) {
    const list = messagesByReport.get(row.report_id) ?? [];
    list.push({
      id: row.id,
      senderRole: row.sender_role === "developer" ? "admin" : "student",
      senderName: row.sender_name,
      body: row.body,
      createdAt: row.created_at,
      attachments: [],
    });
    messagesByReport.set(row.report_id, list);
  }

  return result.results.map((row) => ({
    id: `${TECHNICAL_TICKET_PREFIX}${row.id}`,
    code: row.code,
    studentId,
    studentName: row.reporter_name,
    seatNo: row.seat_no,
    subject: row.subject,
    category: TECHNICAL_REPORT_CATEGORY,
    status: row.status as SupportTicketStatus,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    studentReadAt: row.reporter_read_at,
    adminReadAt: row.developer_read_at,
    messages: messagesByReport.get(row.id) ?? [],
    statusEvents: [],
  }));
}

function auditActorFor(input: {
  actor: SessionUser;
  reporterName: string;
}): AuditActor {
  if (input.actor.role === "admin") return input.actor;
  return {
    role: "student",
    studentId: input.actor.studentId,
    username: input.actor.username,
    displayName: input.reporterName,
  };
}

async function insertReportOnce(input: {
  actor: SessionUser;
  subject: string;
  body: string;
  ip?: string;
}): Promise<{ id: string; code: string }> {
  const next = await env.DB.prepare(
    "SELECT COALESCE(MAX(CAST(code AS INTEGER)), 1000) + 1 AS code FROM technical_reports",
  ).first<{ code: number }>();
  const id = crypto.randomUUID();
  const code = String(next?.code ?? 1001);
  const now = new Date().toISOString();
  const reporterName =
    input.actor.role === "admin"
      ? input.actor.displayName
      : `${input.actor.firstName} ${input.actor.lastName}`.trim();
  const reporterId =
    input.actor.role === "admin" ? input.actor.adminId : input.actor.studentId;
  const reporterRole: TechnicalReportReporterRole =
    input.actor.role === "admin" ? "admin" : "student";

  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technical_reports
       (id, code, reporter_role, reporter_id, reporter_name, subject, status,
        created_at, updated_at, closed_at, reporter_read_at, developer_read_at)
       VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, NULL, ?, NULL)`,
    ).bind(
      id,
      code,
      reporterRole,
      reporterId,
      reporterName,
      input.subject.trim(),
      now,
      now,
      now,
    ),
    env.DB.prepare(
      `INSERT INTO technical_report_messages
       (id, report_id, sender_role, sender_name, body, created_at)
       VALUES (?, ?, 'reporter', ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      id,
      reporterName,
      input.body.trim(),
      now,
    ),
  ]);

  await logAudit({
    actor: auditActorFor({ actor: input.actor, reporterName }),
    action: "technical_report.create",
    targetType: "technical_report",
    targetId: id,
    after: { code, subject: input.subject.trim(), reporterRole },
    ip: input.ip,
  });

  return { id, code };
}

/** Files a technical issue report; any signed-in member or admin may submit. */
export async function createTechnicalReport(input: {
  actor: SessionUser;
  subject: string;
  body: string;
  ip?: string;
}): Promise<{ ok: true; data: { id: string; code: string } } | { ok: false; error: string }> {
  let lastError: unknown;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const created = await insertReportOnce(input);
      return { ok: true, data: created };
    } catch (error) {
      lastError = error;
      const message = String((error as { message?: string })?.message ?? error);
      if (!/unique/i.test(message)) break;
    }
  }
  console.error("createTechnicalReport failed", lastError);
  return { ok: false, error: "ثبت گزارش با خطا مواجه شد؛ دوباره تلاش کنید." };
}

export async function listTechnicalReportsForDeveloper(): Promise<
  TechnicalReport[]
> {
  const result = await env.DB.prepare(
    `${REPORT_SELECT} ORDER BY updated_at DESC, created_at DESC LIMIT 100`,
  ).all<ReportRow>();
  return withMessages(result.results);
}

export async function getTechnicalReportCounts(): Promise<{
  open: number;
  unread: number;
}> {
  const row = await env.DB.prepare(
    `SELECT
       SUM(CASE WHEN status <> 'done' THEN 1 ELSE 0 END) AS open_count,
       SUM(CASE WHEN developer_read_at IS NULL OR developer_read_at < updated_at THEN 1 ELSE 0 END) AS unread_count
     FROM technical_reports`,
  ).first<{ open_count: number | null; unread_count: number | null }>();
  return {
    open: Number(row?.open_count ?? 0),
    unread: Number(row?.unread_count ?? 0),
  };
}

export async function countUnreadTechnicalReportsForDeveloper(): Promise<number> {
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS count FROM technical_reports
     WHERE status <> 'done'
       AND (developer_read_at IS NULL OR developer_read_at < updated_at)`,
  ).first<{ count: number }>();
  return Number(row?.count ?? 0);
}

async function getReportRow(reportId: string): Promise<ReportRow | null> {
  return env.DB.prepare(`${REPORT_SELECT} WHERE id = ?`)
    .bind(reportId)
    .first<ReportRow>();
}

export async function markTechnicalReportAsRead(input: {
  reportId: string;
  admin: AdminSessionUser;
}): Promise<boolean> {
  if (!canAccessTechnicalReports(input.admin)) return false;
  const report = await getReportRow(input.reportId);
  if (!report) return false;
  const result = await env.DB.prepare(
    "UPDATE technical_reports SET developer_read_at = ? WHERE id = ?",
  )
    .bind(new Date().toISOString(), report.id)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

export async function replyToTechnicalReport(input: {
  reportId: string;
  body: string;
  admin: AdminSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!canAccessTechnicalReports(input.admin)) {
    return {
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند به گزارش‌های فنی پاسخ دهد.",
    };
  }
  const report = await getReportRow(input.reportId);
  if (!report) return { ok: false, error: "گزارش پیدا نشد." };
  if (report.status === "done") {
    return { ok: false, error: "این گزارش بسته شده است." };
  }
  const body = input.body.trim();
  if (!body) return { ok: false, error: "متن پاسخ الزامی است." };
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technical_report_messages
       (id, report_id, sender_role, sender_name, body, created_at)
       VALUES (?, ?, 'developer', ?, ?, ?)`,
    ).bind(
      crypto.randomUUID(),
      report.id,
      input.admin.displayName,
      body,
      now,
    ),
    env.DB.prepare(
      `UPDATE technical_reports
       SET status = 'waiting', updated_at = ?, developer_read_at = ?
       WHERE id = ?`,
    ).bind(now, now, report.id),
  ]);
  await logAudit({
    actor: input.admin,
    action: "technical_report.reply",
    targetType: "technical_report",
    targetId: report.id,
    ip: input.ip,
  });
  return { ok: true };
}

/** Marks a reporter's technical ticket as read from their own support desk. */
export async function markTechnicalReportAsReadForReporter(input: {
  reportId: string;
  studentId: string;
}): Promise<boolean> {
  const result = await env.DB.prepare(
    `UPDATE technical_reports
     SET reporter_read_at = ?
     WHERE id = ?
       AND reporter_role = 'student'
       AND reporter_id = ?
       AND EXISTS (
         SELECT 1 FROM technical_report_messages m
         WHERE m.report_id = technical_reports.id
           AND m.sender_role = 'developer'
       )`,
  )
    .bind(new Date().toISOString(), input.reportId, input.studentId)
    .run();
  return (result.meta?.changes ?? 0) > 0;
}

/**
 * Lets the member continue the conversation from their support ticket list
 * once a developer/owner has replied. Before that first reply the report is
 * not exposed to the member at all.
 */
export async function replyToTechnicalReportAsReporter(input: {
  reportId: string;
  body: string;
  student: StudentSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const report = await getReportRow(input.reportId);
  if (
    !report ||
    report.reporter_role !== "student" ||
    report.reporter_id !== input.student.studentId
  ) {
    return { ok: false, error: "گزارش پیدا نشد." };
  }
  const hasDeveloperReply = await env.DB.prepare(
    `SELECT 1 AS found FROM technical_report_messages
     WHERE report_id = ? AND sender_role = 'developer'
     LIMIT 1`,
  )
    .bind(report.id)
    .first<{ found: number }>();
  if (!hasDeveloperReply) return { ok: false, error: "گزارش پیدا نشد." };
  if (report.status === "done") {
    return { ok: false, error: "این گزارش بسته شده است." };
  }
  const body = input.body.trim();
  if (!body) return { ok: false, error: "متن پاسخ الزامی است." };
  const now = new Date().toISOString();
  const reporterName =
    `${input.student.firstName} ${input.student.lastName}`.trim();
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO technical_report_messages
       (id, report_id, sender_role, sender_name, body, created_at)
       VALUES (?, ?, 'reporter', ?, ?, ?)`,
    ).bind(crypto.randomUUID(), report.id, reporterName, body, now),
    env.DB.prepare(
      `UPDATE technical_reports
       SET status = 'open', updated_at = ?, closed_at = NULL
       WHERE id = ?`,
    ).bind(now, report.id),
  ]);
  await logAudit({
    actor: auditActorFor({ actor: input.student, reporterName }),
    action: "technical_report.reporter_reply",
    targetType: "technical_report",
    targetId: report.id,
    ip: input.ip,
  });
  return { ok: true };
}

export async function setTechnicalReportStatus(input: {
  reportId: string;
  status: SupportTicketStatus;
  admin: AdminSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!canAccessTechnicalReports(input.admin)) {
    return {
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند وضعیت گزارش فنی را تغییر دهد.",
    };
  }
  const report = await getReportRow(input.reportId);
  if (!report) return { ok: false, error: "گزارش پیدا نشد." };
  const now = new Date().toISOString();
  await env.DB.prepare(
    `UPDATE technical_reports
     SET status = ?, closed_at = ?, updated_at = ?, developer_read_at = ?
     WHERE id = ?`,
  )
    .bind(
      input.status,
      input.status === "done" ? now : null,
      now,
      now,
      report.id,
    )
    .run();
  await logAudit({
    actor: input.admin,
    action: "technical_report.status",
    targetType: "technical_report",
    targetId: report.id,
    before: { status: report.status },
    after: { status: input.status },
    ip: input.ip,
  });
  return { ok: true };
}

export async function deleteTechnicalReport(input: {
  reportId: string;
  admin: AdminSessionUser;
  ip?: string;
}): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!canAccessTechnicalReports(input.admin)) {
    return {
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند گزارش فنی را حذف کند.",
    };
  }
  const report = await getReportRow(input.reportId);
  if (!report) return { ok: false, error: "گزارش پیدا نشد." };
  if (report.status !== "done") {
    return { ok: false, error: "ابتدا گزارش را ببندید، سپس آن را حذف کنید." };
  }
  const results = await env.DB.batch([
    env.DB.prepare(
      `DELETE FROM technical_report_messages
       WHERE report_id = ? AND EXISTS (
         SELECT 1 FROM technical_reports WHERE id = ? AND status = 'done'
       )`,
    ).bind(report.id, report.id),
    env.DB.prepare(
      "DELETE FROM technical_reports WHERE id = ? AND status = 'done'",
    ).bind(report.id),
  ]);
  if ((results[results.length - 1]?.meta?.changes ?? 0) === 0) {
    return { ok: false, error: "ابتدا گزارش را ببندید، سپس آن را حذف کنید." };
  }
  await logAudit({
    actor: input.admin,
    action: "technical_report.delete",
    targetType: "technical_report",
    targetId: report.id,
    before: { code: report.code, status: report.status },
    ip: input.ip,
  });
  return { ok: true };
}
