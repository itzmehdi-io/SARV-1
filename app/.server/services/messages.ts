import { env } from "~/.server/env";
import { logAudit } from "./audit";
import type {
  AdminMessage,
  AdminSessionUser,
  MessageAudience,
  MessageLabel,
} from "~/shared/types";

type MessageRow = {
  id: string;
  body: string;
  label: string;
  audience: string;
  user_ids: string | null;
  is_active: number;
  created_at: string;
  created_by: string | null;
};

function mapRow(row: MessageRow): AdminMessage {
  let userIds: string[] = [];
  try {
    const parsed = JSON.parse(row.user_ids ?? "[]");
    if (Array.isArray(parsed)) userIds = parsed.filter((id) => typeof id === "string");
  } catch {
    userIds = [];
  }
  return {
    id: row.id,
    body: row.body,
    label: row.label as MessageLabel,
    audience: row.audience as MessageAudience,
    userIds,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    createdBy: row.created_by,
  };
}

/** Active announcements for a surface. Home never receives member-only ones. */
export async function listActiveMessages(opts: {
  surface: "home" | "member";
  studentId?: string;
}): Promise<AdminMessage[]> {
  // Filter by audience in SQL *before* the limit, otherwise 20 newer
  // messages for other audiences push applicable ones out of the window.
  const audienceSql =
    opts.surface === "home"
      ? "audience = 'all'"
      : opts.studentId
        ? "(audience IN ('all', 'members') OR (audience = 'users' AND EXISTS (SELECT 1 FROM json_each(user_ids) WHERE value = ?)))"
        : "audience IN ('all', 'members')";
  const stmt = env.DB.prepare(
    `SELECT id, body, label, audience, user_ids, is_active, created_at, created_by
     FROM admin_messages WHERE is_active = 1 AND ${audienceSql}
     ORDER BY created_at DESC LIMIT 20`,
  );
  const result = await (opts.surface === "member" && opts.studentId
    ? stmt.bind(opts.studentId)
    : stmt
  ).all<MessageRow>();
  return result.results.map(mapRow);
}

export async function listMessages(): Promise<AdminMessage[]> {
  const result = await env.DB.prepare(
    `SELECT id, body, label, audience, user_ids, is_active, created_at, created_by
     FROM admin_messages ORDER BY created_at DESC LIMIT 100`,
  ).all<MessageRow>();
  return result.results.map(mapRow);
}

/** Names for the member ids referenced by "users" messages. */
export async function listStudentNames(
  ids: string[],
): Promise<Record<string, string>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return {};
  const placeholders = unique.map(() => "?").join(", ");
  const result = await env.DB.prepare(
    `SELECT id, first_name, last_name FROM students WHERE id IN (${placeholders})`,
  )
    .bind(...unique)
    .all<{ id: string; first_name: string; last_name: string }>();
  const names: Record<string, string> = {};
  for (const row of result.results) {
    names[row.id] = `${row.first_name} ${row.last_name}`.trim();
  }
  return names;
}

export async function createMessage(input: {
  body: string;
  label: MessageLabel;
  audience: MessageAudience;
  userIds: string[];
  admin: AdminSessionUser;
  ip?: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO admin_messages
     (id, body, label, audience, user_ids, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  )
    .bind(
      id,
      input.body.trim(),
      input.label,
      input.audience,
      input.audience === "users" ? JSON.stringify(input.userIds) : null,
      input.admin.adminId,
      now,
      now,
    )
    .run();
  await logAudit({
    actor: input.admin,
    action: "message.create",
    targetType: "admin_message",
    targetId: id,
    after: { label: input.label, audience: input.audience },
    ip: input.ip,
  });
}

export async function setMessageActive(
  id: string,
  active: boolean,
  admin?: AdminSessionUser,
  ip?: string,
): Promise<void> {
  const result = await env.DB.prepare(
    "UPDATE admin_messages SET is_active = ?, updated_at = ? WHERE id = ?",
  )
    .bind(active ? 1 : 0, new Date().toISOString(), id)
    .run();
  if (admin && (result.meta?.changes ?? 0) > 0) {
    await logAudit({
      actor: admin,
      action: active ? "message.activate" : "message.deactivate",
      targetType: "admin_message",
      targetId: id,
      ip,
    });
  }
}

export async function deleteMessage(
  id: string,
  admin?: AdminSessionUser,
  ip?: string,
): Promise<void> {
  const result = await env.DB.prepare("DELETE FROM admin_messages WHERE id = ?")
    .bind(id)
    .run();
  if (admin && (result.meta?.changes ?? 0) > 0) {
    await logAudit({
      actor: admin,
      action: "message.delete",
      targetType: "admin_message",
      targetId: id,
      ip,
    });
  }
}
