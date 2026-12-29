/**
 * Operator recovery for a primary-admin (owner) lockout.
 *
 *   node scripts/promote-admin.ts list
 *   node scripts/promote-admin.ts promote <username>
 *   DATABASE_PATH=/srv/camp/app.db node scripts/promote-admin.ts promote admin
 *
 * Why this exists: the admins panel hides the owner row from non-owners, so
 * a site can look like it has no primary admin while a hidden active owner
 * exists — and then the repair migrations (0018/0019) correctly do nothing.
 * The same lockout happens if a migration was recorded in
 * `schema_migrations` without its effect landing. Either way nobody who can
 * sign in can manage administrators, and no in-app path can fix it.
 *
 * `promote` is the definitive server-shell fix: it promotes one named,
 * existing admin to owner in BOTH places the app reads — the legacy
 * `admins.role` column and the `admin_roles` table — and reactivates the
 * account, so the named admin can sign in and manage administrators again.
 * It is idempotent, never demotes or otherwise touches other admins (a
 * hidden owner stays owner), and never reads or prints password hashes.
 * If `admin_roles` itself is missing (recorded-but-ineffective migration),
 * it is recreated with the 0017 schema before promoting.
 */
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { openSqlite, type Db } from "../app/.server/db/sqlite.ts";

export type OperatorAdmin = {
  username: string;
  displayName: string;
  /** Legacy `admins.role` column value. */
  role: string;
  /** Rows from `admin_roles` (empty when the table/rows are missing). */
  roles: string[];
  isActive: boolean;
  createdAt: string;
};

type AdminRow = {
  id: string;
  username: string;
  display_name: string;
  role: string;
  is_active: number;
  created_at: string;
};

async function tableExists(db: Db, name: string): Promise<boolean> {
  const row = await db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .bind(name)
    .first<{ name: string }>();
  return Boolean(row);
}

/**
 * Recreate `admin_roles` if it is missing. A migration recorded as applied
 * whose DDL never landed would otherwise make every role repair a no-op;
 * the recovery command must not depend on that state being sane.
 */
async function ensureAdminRolesTable(db: Db): Promise<void> {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS admin_roles (
       admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
       role TEXT NOT NULL,
       assigned_at TEXT NOT NULL,
       PRIMARY KEY (admin_id, role)
     );
     CREATE INDEX IF NOT EXISTS admin_roles_role_idx ON admin_roles(role);`,
  );
}

/**
 * Every admin with both role representations and active flag — including
 * owners the panel hides from non-owners. No password material is selected.
 */
export async function listOperatorAdmins(db: Db): Promise<OperatorAdmin[]> {
  if (!(await tableExists(db, "admins"))) {
    throw new Error(
      "no `admins` table in this database — is DATABASE_PATH pointing at the camp database?",
    );
  }
  const hasRoles = await tableExists(db, "admin_roles");
  const { results } = await db
    .prepare(
      `SELECT id, username, display_name, role, is_active, created_at
       FROM admins ORDER BY created_at ASC, id ASC`,
    )
    .all<AdminRow>();
  const rolesByAdmin = new Map<string, string[]>();
  if (hasRoles) {
    const roleRows = await db
      .prepare("SELECT admin_id, role FROM admin_roles ORDER BY rowid ASC")
      .all<{ admin_id: string; role: string }>();
    for (const row of roleRows.results ?? []) {
      const list = rolesByAdmin.get(row.admin_id) ?? [];
      list.push(row.role);
      rolesByAdmin.set(row.admin_id, list);
    }
  }
  return (results ?? []).map((row) => ({
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    roles: rolesByAdmin.get(row.id) ?? [],
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  }));
}

/**
 * Promote one existing admin (matched case-insensitively, like login) to
 * owner in `admins.role` and `admin_roles`, reactivating the account.
 * Idempotent; other admins are left exactly as they are.
 * Returns the full admin list after the change.
 */
export async function promoteAdminToOwner(
  db: Db,
  username: string,
  now: string = new Date().toISOString(),
): Promise<OperatorAdmin[]> {
  const wanted = username.trim();
  if (!wanted) throw new Error("promote needs a username");
  if (!(await tableExists(db, "admins"))) {
    throw new Error(
      "no `admins` table in this database — is DATABASE_PATH pointing at the camp database?",
    );
  }
  const admin = await db
    .prepare(
      `SELECT id, username, display_name, role, is_active, created_at
       FROM admins WHERE lower(username) = lower(?)`,
    )
    .bind(wanted)
    .first<AdminRow>();
  if (!admin) {
    const known = (await listOperatorAdmins(db))
      .map((row) => row.username)
      .join(", ");
    throw new Error(
      `no admin named "${wanted}"${known ? ` — existing admins: ${known}` : " — the admins table is empty"}`,
    );
  }

  await ensureAdminRolesTable(db);
  // Both writes in one transaction: a half-promoted admin (owner in one
  // representation only) is exactly the state this command exists to repair.
  await db.batch([
    db
      .prepare("UPDATE admins SET role = 'owner', is_active = 1 WHERE id = ?")
      .bind(admin.id),
    db
      .prepare(
        `INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
         VALUES (?, 'owner', ?)`,
      )
      .bind(admin.id, now),
  ]);
  return listOperatorAdmins(db);
}

export function formatOperatorAdmins(admins: OperatorAdmin[]): string {
  if (admins.length === 0) return "  (no admins in this database)";
  return admins
    .map(
      (admin) =>
        `  ${admin.username}  role=${admin.role}  roles=[${admin.roles.join(", ") || "—"}]  active=${admin.isActive ? "yes" : "no"}  created=${admin.createdAt}`,
    )
    .join("\n");
}

async function main(argv: string[]): Promise<number> {
  const [command, username] = argv;
  if (command !== "list" && command !== "promote") {
    console.error(
      "Usage: node scripts/promote-admin.ts list\n" +
        "       node scripts/promote-admin.ts promote <username>",
    );
    return 1;
  }
  if (command === "promote" && !username) {
    console.error("Usage: node scripts/promote-admin.ts promote <username>");
    return 1;
  }

  const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
  const path =
    configured === ":memory:" ? configured : resolve(process.cwd(), configured);
  const db = openSqlite({ path });
  try {
    if (command === "list") {
      console.log(`admins in ${path}:`);
      console.log(formatOperatorAdmins(await listOperatorAdmins(db)));
      return 0;
    }
    const admins = await promoteAdminToOwner(db, username);
    const promoted = admins.find(
      (admin) => admin.username.toLowerCase() === username.toLowerCase(),
    );
    console.log(
      `✓ "${promoted?.username ?? username}" is now owner (admins.role + admin_roles, active) in ${path}`,
    );
    console.log("admins now:");
    console.log(formatOperatorAdmins(admins));
    return 0;
  } catch (error) {
    console.error(
      `✗ ${error instanceof Error ? error.message : String(error)}`,
    );
    return 1;
  } finally {
    db.raw.close();
  }
}

const isMain =
  Boolean(process.argv[1]) &&
  resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
  process.exitCode = await main(process.argv.slice(2));
}
