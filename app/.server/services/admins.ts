import { env } from "~/.server/env";
import {
  ADMIN_ROLE_MANAGER,
  ADMIN_ROLE_OWNER,
  BUILTIN_ADMIN_ROLES,
  canonicalAdminRole,
  isPrivilegedAdminRole,
  legacyAdminRoleFor,
  normalizeAdminRoles,
} from "~/shared/admin-roles";
import type { AdminListItem, AdminSessionUser } from "~/shared/types";
import { hashPassword, verifyPassword } from "../password";
import { revokeSessionsFor } from "../session";
import { logAudit } from "./audit";

export const PRIMARY_ADMIN_ROLE = ADMIN_ROLE_OWNER;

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

type AdminWithRoles = AdminRow & { roles: string[] };

export type AdminCredentialsInput = {
  username: string;
  displayName: string;
  password?: string;
  roles?: string[];
};

export type AdminRoleCatalog = {
  /** Built-in role names including the privileged owner/developer roles. */
  builtin: string[];
  /** Custom roles added by an owner or developer. */
  custom: string[];
  /** Every assignable role name (for validation messages and badges). */
  all: string[];
};

function mapAdmin(row: AdminRow, roles: string[]): AdminListItem {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    roles,
    isActive: Boolean(row.is_active),
    createdAt: row.created_at,
    lastLoginAt: row.last_login_at,
  };
}

async function rolesMap(): Promise<Map<string, string[]>> {
  const { results } = await env.DB.prepare(
    "SELECT admin_id, role FROM admin_roles ORDER BY rowid ASC",
  ).all<{ admin_id: string; role: string }>();
  const map = new Map<string, string[]>();
  for (const row of results ?? []) {
    const list = map.get(row.admin_id) ?? [];
    list.push(row.role);
    map.set(row.admin_id, list);
  }
  return map;
}

function rolesForRow(row: AdminRow, map: Map<string, string[]>): string[] {
  return normalizeAdminRoles(row.role, map.get(row.id));
}

/**
 * Lists administrators. Non-owner viewers never receive the primary admin's
 * row: it is filtered server-side as well as hidden in the UI.
 */
export async function listAdmins(
  viewer?: Pick<AdminSessionUser, "isPrimary">,
): Promise<AdminListItem[]> {
  const [{ results }, map] = await Promise.all([
    env.DB.prepare(
      `SELECT id, username, display_name, password_hash, role, is_active, created_at, last_login_at
       FROM admins
       ORDER BY CASE role WHEN ? THEN 0 ELSE 1 END, created_at ASC`,
    )
      .bind(PRIMARY_ADMIN_ROLE)
      .all<AdminRow>(),
    rolesMap(),
  ]);
  const hideOwners = viewer ? !viewer.isPrimary : false;
  return (results ?? [])
    .map((row) => mapAdmin(row, rolesForRow(row, map)))
    .filter((admin) => !hideOwners || !admin.roles.includes(ADMIN_ROLE_OWNER));
}

export async function listAdminRoles(): Promise<AdminRoleCatalog> {
  const { results } = await env.DB.prepare(
    "SELECT name FROM custom_admin_roles ORDER BY created_at ASC, name ASC",
  ).all<{ name: string }>();
  const builtin = [...BUILTIN_ADMIN_ROLES];
  const builtinSet = new Set<string>(builtin);
  const custom = [...new Set((results ?? []).map((row) => canonicalAdminRole(row.name)))]
    .filter((name) => !builtinSet.has(name));
  const seen = new Set<string>([...builtin, ...custom]);
  return { builtin, custom, all: [...seen] };
}

async function getAdminById(id: string): Promise<AdminWithRoles | null> {
  const row = await env.DB.prepare(
    `SELECT id, username, display_name, password_hash, role, is_active, created_at, last_login_at
     FROM admins WHERE id = ?`,
  )
    .bind(id)
    .first<AdminRow>();
  if (!row) return null;
  const { results } = await env.DB.prepare(
    "SELECT role FROM admin_roles WHERE admin_id = ? ORDER BY rowid ASC",
  )
    .bind(row.id)
    .all<{ role: string }>();
  return {
    ...row,
    roles: normalizeAdminRoles(
      row.role,
      (results ?? []).map((entry) => entry.role),
    ),
  };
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

export function canManageAdmins(
  actor: Pick<AdminSessionUser, "isPrimary" | "isDeveloper">,
): boolean {
  return actor.isPrimary || actor.isDeveloper;
}

function validateRoles(
  inputRoles: string[] | undefined,
  actor: AdminSessionUser,
  catalog: AdminRoleCatalog,
  options: { defaultRole?: string } = {},
): { ok: true; roles: string[] } | { ok: false; error: string; field?: string } {
  const requested = (inputRoles ?? [])
    .map(canonicalAdminRole)
    .filter(Boolean);
  const unique = [...new Set(requested)];
  if (unique.length === 0) {
    if (options.defaultRole) {
      return { ok: true, roles: [options.defaultRole] };
    }
    return {
      ok: false,
      error: "حداقل یک نقش برای مدیر انتخاب کنید.",
      field: "roles",
    };
  }

  if (!actor.isPrimary && unique.some(isPrivilegedAdminRole)) {
    return {
      ok: false,
      error: "فقط مدیر اصلی می‌تواند نقش مدیر اصلی یا توسعه‌دهنده را تعیین کند.",
      field: "roles",
    };
  }

  const allowed = new Set(catalog.all);
  const unknown = unique.filter((role) => !allowed.has(role));
  if (unknown.length > 0) {
    return {
      ok: false,
      error: `نقش «${unknown[0]}» معتبر نیست.`,
      field: "roles",
    };
  }
  return { ok: true, roles: unique };
}

async function replaceAdminRoles(
  adminId: string,
  roles: string[],
): Promise<ReturnType<typeof env.DB.prepare>[]> {
  const now = new Date().toISOString();
  return [
    env.DB.prepare("DELETE FROM admin_roles WHERE admin_id = ?").bind(adminId),
    ...roles.map((role) =>
      env.DB.prepare(
        `INSERT INTO admin_roles (admin_id, role, assigned_at)
         VALUES (?, ?, ?)`,
      ).bind(adminId, role, now),
    ),
  ];
}

export async function createAdmin(
  input: AdminCredentialsInput & { password: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult<{ id: string }>> {
  if (!canManageAdmins(actor)) {
    return { ok: false, error: "شما اجازهٔ افزودن مدیر را ندارید." };
  }
  const catalog = await listAdminRoles();
  const rolesResult = validateRoles(input.roles, actor, catalog, {
    defaultRole: ADMIN_ROLE_MANAGER,
  });
  if (!rolesResult.ok) return rolesResult;
  const roles = rolesResult.roles;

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
    const statements = [
      env.DB.prepare(
        `INSERT INTO admins (id, username, display_name, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`,
      ).bind(
        id,
        input.username,
        input.displayName,
        passwordHash,
        legacyAdminRoleFor(roles),
        now,
      ),
      ...roles.map((role) =>
        env.DB.prepare(
          `INSERT INTO admin_roles (admin_id, role, assigned_at)
           VALUES (?, ?, ?)`,
        ).bind(id, role, now),
      ),
    ];
    await env.DB.batch(statements);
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
    after: { username: input.username, displayName: input.displayName, roles },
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

  let nextRoles = target.roles;
  if (!isSelf) {
    if (!canManageAdmins(actor)) {
      return { ok: false, error: "شما اجازهٔ ویرایش مدیران دیگر را ندارید." };
    }
    if (target.roles.includes(ADMIN_ROLE_OWNER) && !actor.isPrimary) {
      return { ok: false, error: "این حساب قابل ویرایش نیست." };
    }
    // Only the owner may touch an account that carries the developer role:
    // assigning or removing a privileged role is an owner-only action.
    if (
      !actor.isPrimary &&
      target.roles.some(isPrivilegedAdminRole)
    ) {
      return {
        ok: false,
        error: "فقط مدیر اصلی می‌تواند حساب‌های دارای نقش ویژه را ویرایش کند.",
      };
    }
    if (input.roles !== undefined) {
      const catalog = await listAdminRoles();
      const validated = validateRoles(input.roles, actor, catalog);
      if (!validated.ok) return validated;
      nextRoles = validated.roles;
      if (
        target.roles.includes(ADMIN_ROLE_OWNER) &&
        !nextRoles.includes(ADMIN_ROLE_OWNER)
      ) {
        const owners = await env.DB.prepare(
          `SELECT COUNT(DISTINCT admin_id) AS count FROM admin_roles WHERE role = ?`,
        )
          .bind(ADMIN_ROLE_OWNER)
          .first<{ count: number }>();
        if (Number(owners?.count ?? 0) <= 1) {
          return {
            ok: false,
            error: "حداقل یک مدیر اصلی باید در سامانه باقی بماند.",
            field: "roles",
          };
        }
      }
    }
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
  const rolesChanged =
    !isSelf &&
    (nextRoles.length !== target.roles.length ||
      nextRoles.some((role) => !target.roles.includes(role)));

  const now = new Date().toISOString();
  try {
    const statement = passwordHash
      ? env.DB.prepare(
          `UPDATE admins
           SET username = ?, display_name = ?, password_hash = ?, role = ?
           WHERE id = ?`,
        ).bind(
          input.username,
          input.displayName,
          passwordHash,
          legacyAdminRoleFor(nextRoles),
          target.id,
        )
      : env.DB.prepare(
          `UPDATE admins
           SET username = ?, display_name = ?, role = ?
           WHERE id = ?`,
        ).bind(
          input.username,
          input.displayName,
          legacyAdminRoleFor(nextRoles),
          target.id,
        );
    if (rolesChanged) {
      await env.DB.batch([
        statement,
        ...(await replaceAdminRoles(target.id, nextRoles)),
      ]);
    } else {
      await statement.run();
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
      roles: target.roles,
    },
    after: {
      username: input.username,
      displayName: input.displayName,
      roles: nextRoles,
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
  if (!canManageAdmins(actor)) {
    return { ok: false, error: "شما اجازهٔ حذف مدیر را ندارید." };
  }

  const target = await getAdminById(id);
  if (!target) return { ok: false, error: "مدیر پیدا نشد." };
  if (target.id === actor.adminId) {
    return { ok: false, error: "حساب خودتان را نمی‌توانید حذف کنید." };
  }
  if (target.roles.includes(ADMIN_ROLE_OWNER)) {
    // A redundant primary admin may be deleted by another primary admin;
    // the last remaining one is protected so the system is never left
    // without an owner.
    if (!actor.isPrimary) {
      return { ok: false, error: "حساب مدیر اصلی قابل حذف نیست." };
    }
    const owners = await env.DB.prepare(
      `SELECT COUNT(DISTINCT admin_id) AS count FROM admin_roles WHERE role = ?`,
    )
      .bind(ADMIN_ROLE_OWNER)
      .first<{ count: number }>();
    if (Number(owners?.count ?? 0) <= 1) {
      return {
        ok: false,
        error: "حداقل یک مدیر اصلی باید در سامانه باقی بماند.",
      };
    }
  }
  if (!actor.isPrimary && target.roles.some(isPrivilegedAdminRole)) {
    return {
      ok: false,
      error: "فقط مدیر اصلی می‌تواند حساب‌های دارای نقش ویژه را حذف کند.",
    };
  }

  await env.DB.batch([
    env.DB.prepare(
      "DELETE FROM sessions WHERE role = 'admin' AND subject_id = ?",
    ).bind(target.id),
    env.DB.prepare("DELETE FROM admin_roles WHERE admin_id = ?").bind(target.id),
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
      roles: target.roles,
    },
    ip,
  });

  return { ok: true, data: undefined };
}

export async function createCustomRole(
  input: { name: string },
  actor: AdminSessionUser,
  ip?: string,
): Promise<AdminServiceResult<{ name: string }>> {
  if (!canManageAdmins(actor)) {
    return { ok: false, error: "شما اجازهٔ افزودن نقش جدید را ندارید." };
  }
  const name = input.name.trim();
  const canonicalName = canonicalAdminRole(name);
  if (!name) {
    return { ok: false, error: "نام نقش الزامی است.", field: "name" };
  }
  if (
    (BUILTIN_ADMIN_ROLES as readonly string[]).includes(canonicalName) ||
    isPrivilegedAdminRole(canonicalName)
  ) {
    return {
      ok: false,
      error: "این نقش از قبل در سامانه وجود دارد.",
      field: "name",
    };
  }
  const existing = await env.DB.prepare(
    "SELECT name FROM custom_admin_roles WHERE lower(name) = lower(?) LIMIT 1",
  )
    .bind(name)
    .first<{ name: string }>();
  if (existing) {
    return {
      ok: false,
      error: "این نقش قبلاً ایجاد شده است.",
      field: "name",
    };
  }
  try {
    await env.DB.prepare(
      `INSERT INTO custom_admin_roles (name, created_by, created_at)
       VALUES (?, ?, ?)`,
    )
      .bind(name, actor.adminId, new Date().toISOString())
      .run();
  } catch (error) {
    console.error("createCustomRole failed", error);
    return { ok: false, error: "افزودن نقش با خطا مواجه شد." };
  }
  await logAudit({
    actor,
    action: "admin.role_create",
    targetType: "admin_role",
    targetId: name,
    after: { name },
    ip,
  });
  return { ok: true, data: { name } };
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
