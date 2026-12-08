import { env } from "~/.server/env";
import type { AdminSessionUser } from "~/shared/types";

export type AuditActor =
  | AdminSessionUser
  | {
      role: "student";
      studentId: string;
      username: string;
      displayName: string;
    };

export async function logAudit(options: {
  actor: AuditActor;
  action: string;
  targetType?: string;
  targetId?: string;
  before?: unknown;
  after?: unknown;
  ip?: string;
}): Promise<void> {
  try {
    const actor = options.actor;
    const actorRole = actor.role === "student" ? "student" : "admin";
    const actorId = actor.role === "student" ? actor.studentId : actor.adminId;
    await env.DB.prepare(
      `INSERT INTO audit_logs
       (id, actor_role, actor_id, actor_username, action, target_type, target_id, before_json, after_json, ip, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
      .bind(
        crypto.randomUUID(),
        actorRole,
        actorId,
        options.actor.username,
        options.action,
        options.targetType ?? null,
        options.targetId ?? null,
        options.before === undefined ? null : JSON.stringify(options.before),
        options.after === undefined ? null : JSON.stringify(options.after),
        options.ip ?? null,
        new Date().toISOString(),
      )
      .run();
  } catch (error) {
    console.error("audit log failed", error);
  }
}
