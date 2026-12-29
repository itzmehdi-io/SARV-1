/**
 * Creates (or updates) an admin account in the app's SQLite database.
 *
 * The first admin inserted into an empty database receives the primary
 * "owner" role; every later one gets the regular "admin" role. Naming an
 * existing user resets that user's password instead of failing.
 *
 * Usage:
 *   node scripts/create-admin.ts <username> <password> ["Display Name"]
 *   ADMIN_PASSWORD=... node scripts/create-admin.ts admin "مدیر کمپ"
 *   DATABASE_PATH=/srv/camp/app.db node scripts/create-admin.ts admin s3cret
 *
 * Omitting the display name keeps the existing value when resetting a password;
 * a brand-new account receives "مدیر کمپ". Prefer ADMIN_PASSWORD over a shell
 * argument so the secret stays out of shell history and `ps`.
 * * Hashing goes through `app/.server/password.ts`, so the stored value is the
 * exact format the login route verifies — there is no second copy of the
 * PBKDF2 parameters to keep in sync.
 */
import { resolve } from "node:path";
import { openSqlite } from "../app/.server/db/sqlite.ts";
import { hashPassword } from "../app/.server/password.ts";

const positional = process.argv.slice(2);
const [username, passwordArg, ...rest] = positional;
// Prefer ADMIN_PASSWORD env so the secret stays out of shell history and ps.
// An empty ADMIN_PASSWORD is not a password: fall back to the argument
// rather than silently validating a zero-length string.
const password = process.env.ADMIN_PASSWORD?.trim() || passwordArg;
// Omitting the display name on an existing account keeps its current name;
// a brand-new admin still needs a sensible default.
const displayName = rest[0] ?? "";

if (!username || !password) {
  console.error(
    'Usage: node scripts/create-admin.ts <username> <password> ["Display Name"]',
  );
  process.exit(1);
}

if (password.length < 8) {
  console.error("Password must be at least 8 characters.");
  process.exit(1);
}

const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
const path =
  configured === ":memory:" ? configured : resolve(process.cwd(), configured);
const db = openSqlite({ path });
const normalized = username.toLowerCase();

try {
  const clash = await db
    .prepare(
      "SELECT username FROM admins WHERE lower(username) = ? AND username <> ?",
    )
    .bind(normalized, normalized)
    .first<{ username: string }>();
  if (clash) {
    console.error(
      `✗ an admin named "${clash.username}" already exists (usernames are case-insensitive at login)`,
    );
    process.exit(1);
  }
  const passwordHash = await hashPassword(password);
  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await db
    .prepare(
      `INSERT INTO admins (id, username, display_name, password_hash, role, is_active, created_at)
       VALUES (?, ?, ?, ?,
         CASE WHEN EXISTS (SELECT 1 FROM admins WHERE role = 'owner')
              THEN 'admin' ELSE 'owner' END,
         1, ?)
       ON CONFLICT(username) DO UPDATE SET
         password_hash = excluded.password_hash,
         display_name = CASE WHEN excluded.display_name = ''
                              THEN admins.display_name ELSE excluded.display_name END,
         is_active = 1`,
    )
    .bind(id, normalized, displayName || "مدیر کمپ", passwordHash, now)
    .run();

  // A password reset must kill existing sessions for that admin.
  const existing = await db
    .prepare("SELECT id, role FROM admins WHERE lower(username) = ?")
    .bind(normalized)
    .first<{ id: string; role: string }>();
  if (existing) {
    await db
      .prepare("DELETE FROM sessions WHERE role = 'admin' AND subject_id = ?")
      .bind(existing.id)
      .run();
  }

  // Keep the multi-role table (0017) in sync: this script used to write only
  // the legacy admins.role column, so the install-created primary admin had
  // no owner row in admin_roles. The table may not exist yet when the script
  // runs against a pre-0017 database; migration 0018 repairs that on update.
  const rolesTable = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'admin_roles'",
    )
    .first<{ name: string }>();
  if (existing && rolesTable) {
    // Recovery path: if no primary admin exists anywhere, the account the
    // operator is (re)creating from the server is the install admin and
    // becomes the owner, instead of leaving the site with nobody able to
    // manage administrators.
    const owner = await db
      .prepare(
        `SELECT id FROM admins WHERE role = 'owner'
         UNION SELECT admin_id FROM admin_roles WHERE role = 'owner'
         LIMIT 1`,
      )
      .first<{ id: string }>();
    if (!owner) {
      await db
        .prepare("UPDATE admins SET role = 'owner' WHERE id = ?")
        .bind(existing.id)
        .run();
      existing.role = "owner";
    }
    // Seed the roles-table row only for accounts that have none, so resetting
    // a password never clobbers roles assigned in the panel.
    const roleLabel =
      existing.role === "owner" || existing.role === "developer"
        ? existing.role
        : "مدیر";
    await db
      .prepare(
        `INSERT OR IGNORE INTO admin_roles (admin_id, role, assigned_at)
         SELECT ?, ?, ?
         WHERE NOT EXISTS (SELECT 1 FROM admin_roles WHERE admin_id = ?)`,
      )
      .bind(existing.id, roleLabel, now, existing.id)
      .run();
  }

  const row = await db
    .prepare(
      "SELECT username, display_name, role, is_active FROM admins WHERE username = ?",
    )
    .bind(normalized)
    .first<{ username: string; display_name: string; role: string; is_active: number }>();

  console.log(`✓ admin "${row?.username}" (${row?.role}) is ready in ${path}`);
  if (row?.is_active !== 1) {
    console.log("  note: the account exists but is disabled.");
  }
} catch (error) {
  console.error("✗ failed to create admin:", error);
  process.exitCode = 1;
} finally {
  db.raw.close();
}
