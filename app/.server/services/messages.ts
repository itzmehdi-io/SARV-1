import { env } from "~/.server/env";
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
  const result = await env.DB.prepare(
    `SELECT id, body, label, audience, user_ids, is_active, created_at, created_by
     FROM admin_messages WHERE is_active = 1 ORDER BY created_at DESC LIMIT 20`,
  ).all<MessageRow>();
  return result.results.map(mapRow).filter((message) => {
    if (opts.surface === "home") return message.audience === "all";
    if (message.audience === "all" || message.audience === "members") return true;
    return Boolean(opts.studentId && message.userIds.includes(opts.studentId));
  });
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
}): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO admin_messages
     (id, body, label, audience, user_ids, is_active, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`,
  )
    .bind(
      crypto.randomUUID(),
      input.body.trim(),
      input.label,
      input.audience,
      input.audience === "users" ? JSON.stringify(input.userIds) : null,
      input.admin.adminId,
      now,
      now,
    )
    .run();
}

export async function setMessageActive(
  id: string,
  active: boolean,
): Promise<void> {
  await env.DB.prepare(
    "UPDATE admin_messages SET is_active = ?, updated_at = ? WHERE id = ?",
  )
    .bind(active ? 1 : 0, new Date().toISOString(), id)
    .run();
}

export async function deleteMessage(id: string): Promise<void> {
  await env.DB.prepare("DELETE FROM admin_messages WHERE id = ?").bind(id).run();
}
