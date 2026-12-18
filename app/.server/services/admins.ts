import { env } from "~/.server/env";
import type { AdminListItem, AdminSessionUser } from "~/shared/types";
import { hashPassword, verifyPassword } from "../password";
import { revokeSessionsFor } from "../session";
import { logAudit } from "./audit";

export const PRIMARY_ADMIN_ROLE = "owner";

export type AdminServiceResult<T = void> =
  | { ok: true; data: T }
  | { ok: false; error: string; field?: string };

type AdminRow = {
  id: string;
  username: string;
  display_name: string;
  password_hash: string;
  role: string;
  is_active: number;
  created_at: string;
  last_login_at: string | null;
};

export type AdminCredentialsInput = {
  username: string;
  displayName: string;
  password?: string;
};

function mapAdmin(row: AdminRow): AdminListItem {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

export async function listAdmins(): Promise<AdminListItem[]> {
  const { results } = await env.DB.prepare(
    `SELECT id, username, display_name, password_hash, role, is_active, created_at, last_login_at
     FROM admins
     ORDER BY CASE role WHEN ? THEN 0 ELSE 1 END, created_at ASC`,
  )
    .bind(PRIMARY_ADMIN_ROLE)
    .all<AdminRow>();
  return (results ?? []).map(mapAdmin);
}

async function getAdminById(id: string): Promise<AdminRow | null> {
  return await env.DB.prepare(
    `SELECT id, username, display_name, password_hash, role, is_active, created_at, last_login_at
     FROM admins WHERE id = ?`,
  )
    .bind(id)
    .first<AdminRow>();
}

async function usernameTaken(
  username: string,
  exceptId?: string,
): Promise<boolean> {
  const row = exceptId
    ? await env.DB.prepare(
        "SELECT id FROM admins WHERE lower(username) = lower(?) AND id <> ? LIMIT 1",
      )
        .bind(username, exceptId)
        .first<{ id: string }>()
    : await env.DB.prepare(
        "SELECT id FROM admins WHERE lower(username) = lower(?) LIMIT 1",
      )
        .bind(username)
        .first<{ id: string }>();
  return Boolean(row);
}

export async function createAdmin(
  input: AdminCredentialsInput & { password: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult<{ id: string }>> {
  if (!actor.isPrimary) {
    return { ok: false, error: "فقط مدیر اصلی می‌تواند مدیر جدید اضافه کند." };
  }
  if (await usernameTaken(input.username)) {
    return {
      ok: false,
      error: "این نام کاربری قبلاً برای مدیر دیگری ثبت شده است.",
      field: "username",
    };
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const passwordHash = await hashPassword(input.password);

  try {
    await env.DB.prepare(
      `INSERT INTO admins (id, username, display_name, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?, 'admin', 1, ?)`,
    )
      .bind(id, input.username, input.displayName, passwordHash, now)
      .run();
  } catch (error) {
    if (String(error).includes("admins.username")) {
      return {
        ok: false,
        error: "این نام کاربری قبلاً برای مدیر دیگری ثبت شده است.",
        field: "username",
      };
    }
    console.error("createAdmin failed", error);
    return { ok: false, error: "افزودن مدیر با خطا مواجه شد." };
  }

  await logAudit({
    actor,
    action: "admin.create",
    targetType: "admin",
    targetId: id,
    after: { username: input.username, displayName: input.displayName },
    ip,
  });

  return { ok: true, data: { id } };
}

export async function updateAdmin(
  input: AdminCredentialsInput & { id: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult> {
  const target = await getAdminById(input.id);
  if (!target) return { ok: false, error: "مدیر پیدا نشد." };

  const isSelf = target.id === actor.adminId;
  if (isSelf && input.password) {
    // Own password changes must go through changeOwnAdminPassword, which
    // verifies the current password and is rate-limited.
    return {
      ok: false,
      error: "برای تغییر رمز خودتان از بخش «تغییر رمز عبور» استفاده کنید.",
      field: "password",
    };
  }
  if (!isSelf && !actor.isPrimary) {
    return { ok: false, error: "فقط مدیر اصلی می‌تواند مدیران دیگر را تغییر دهد." };
  }

  if (await usernameTaken(input.username, target.id)) {
    return {
      ok: false,
      error: "این نام کاربری قبلاً برای مدیر دیگری ثبت شده است.",
      field: "username",
    };
  }

  const passwordHash = input.password
    ? await hashPassword(input.password)
    : null;

  const now = new Date().toISOString();
  try {
    if (passwordHash) {
      await env.DB.prepare(
        `UPDATE admins
         SET username = ?, display_name = ?, password_hash = ?
         WHERE id = ?`,
      )
        .bind(input.username, input.displayName, passwordHash, target.id)
        .run();
    } else {
      await env.DB.prepare(
        "UPDATE admins SET username = ?, display_name = ? WHERE id = ?",
      )
        .bind(input.username, input.displayName, target.id)
        .run();
    }
  } catch (error) {
    if (String(error).includes("admins.username")) {
      return {
        ok: false,
        error: "این نام کاربری قبلاً برای مدیر دیگری ثبت شده است.",
        field: "username",
      };
    }
    console.error("updateAdmin failed", error);
    return { ok: false, error: "ویرایش مدیر با خطا مواجه شد." };
  }

  if (passwordHash) {
    await revokeSessionsFor(
      "admin",
      target.id,
      isSelf ? actor.sessionId : undefined,
    );
  }

  await logAudit({
    actor,
    action: passwordHash ? "admin.password" : "admin.update",
    targetType: "admin",
    targetId: target.id,
    before: {
      username: target.username,
      displayName: target.display_name,
    },
    after: {
      username: input.username,
      displayName: input.displayName,
      passwordChanged: Boolean(passwordHash),
      at: now,
    },
    ip,
  });

  return { ok: true, data: undefined };
}

export async function deleteAdmin(
  id: string,
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult> {
  if (!actor.isPrimary) {
    return { ok: false, error: "فقط مدیر اصلی می‌تواند مدیر حذف کند." };
  }

  const target = await getAdminById(id);
  if (!target) return { ok: false, error: "مدیر پیدا نشد." };
  if (target.id === actor.adminId) {
    return { ok: false, error: "حساب خودتان را نمی‌توانید حذف کنید." };
  }
  if (target.role === PRIMARY_ADMIN_ROLE) {
    return { ok: false, error: "حساب مدیر اصلی قابل حذف نیست." };
  }

  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM sessions WHERE role = 'admin' AND subject_id = ?",
    ).bind(target.id),
    env.DB.prepare("DELETE FROM admins WHERE id = ?").bind(target.id),
  ]);

  await logAudit({
    actor,
    action: "admin.delete",
    targetType: "admin",
    targetId: target.id,
    before: {
      username: target.username,
      displayName: target.display_name,
      role: target.role,
    },
    ip,
  });

  return { ok: true, data: undefined };
}

export async function changeOwnAdminPassword(
  input: { currentPassword: string; newPassword: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult> {
  const target = await getAdminById(actor.adminId);
  if (!target) return { ok: false, error: "حساب مدیر پیدا نشد." };

  if (
    !(await verifyPassword(input.currentPassword, target.password_hash))
  ) {
    return {
      ok: false,
      error: "رمز فعلی صحیح نیست.",
      field: "currentPassword",
    };
  }

  const passwordHash = await hashPassword(input.newPassword);
  await env.DB.prepare("UPDATE admins SET password_hash = ? WHERE id = ?")
    .bind(passwordHash, target.id)
    .run();

  await revokeSessionsFor("admin", target.id, actor.sessionId);

  await logAudit({
    actor,
    action: "admin.password",
    targetType: "admin",
    targetId: target.id,
    after: { username: target.username, self: true },
    ip,
  });

  return { ok: true, data: undefined };
}
