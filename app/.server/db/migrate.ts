import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Db, SqliteDb } from "./sqlite";
// `.ts` is required: scripts/migrate.ts runs under plain `node`, which does
// not resolve extensionless specifiers the way the Vite build does.
import { encryptSecret } from "../password-vault.ts";

/**
 * Applies the project's plain-SQL migrations to any `Db` implementation.
 *
 * The `drizzle/` directory already holds the source of truth used on
 * Cloudflare (`wrangler d1 migrations apply`), and the files are pure SQLite,
 * so a self-hosted server can run exactly the same list instead of keeping a
 * second schema in sync.
 */

export const MIGRATIONS_DIR = fileURLToPath(
  new URL("../../../drizzle", import.meta.url),
);

export type Migration = { name: string; sql: string };

/** Files in lexical order — every name is zero-padded (`0000_`, `0010_`). */
export function listMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  return readdirSync(dir)
    .filter((file) => file.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b))
    .map((name) => ({ name, sql: readFileSync(join(dir, name), "utf8") }));
}

/**
 * Applies every migration not yet recorded, each in its own statement batch,
 * and returns the names it ran. Re-running is a no-op.
 */
export async function migrate(
  db: Db,
  dir: string = MIGRATIONS_DIR,
): Promise<string[]> {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
       name TEXT PRIMARY KEY NOT NULL,
       applied_at TEXT NOT NULL
     )`,
  );

  const recorded = await db
    .prepare("SELECT name FROM schema_migrations")
    .all<{ name: string }>();
  const done = new Set(recorded.results.map((row) => row.name));

  const applied: string[] = [];
  for (const migration of listMigrations(dir)) {
    if (done.has(migration.name)) continue;
    // One transaction per migration, record included: a crash mid-file must
    // not leave half-applied DDL that re-running can never get past
    // ("table already exists" forever). PRAGMA foreign_keys inside a
    // transaction is a no-op, which is fine — openSqlite already enables it,
    // and defer_foreign_keys still applies within the transaction.
    const raw = (db as SqliteDb).raw;
    if (raw) {
      const apply = raw.transaction(() => {
        raw.exec(migration.sql);
        raw
          .prepare(
            "INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)",
          )
          .run(migration.name, new Date().toISOString());
      });
      apply();
    } else {
      await db.exec(migration.sql);
      await db
        .prepare(
          "INSERT INTO schema_migrations (name, applied_at) VALUES (?, ?)",
        )
        .bind(migration.name, new Date().toISOString())
        .run();
    }
    applied.push(migration.name);
  }

  await encryptLegacyPasswords(db);
  return applied;
}

/**
 * Moves any password still held in the legacy `password_plain` column into the
 * encrypted `password_secret` column, then blanks the plaintext copy. Safe to
 * run repeatedly: rows that already have a ciphertext are only blanked, and a
 * database without the new column (an old schema) is left untouched.
 */
export async function encryptLegacyPasswords(
  db: Db,
): Promise<number> {
  const columns = await db
    .prepare("PRAGMA table_info(student_accounts)")
    .all<{ name: string }>();
  const names = new Set(columns.results.map((column) => column.name));
  if (!names.has("password_secret") || !names.has("password_plain")) return 0;

  const rows = await db
    .prepare(
      `SELECT student_id, password_plain, password_secret
       FROM student_accounts
       WHERE password_plain IS NOT NULL`,
    )
    .all<{
      student_id: string;
      password_plain: string | null;
      password_secret: string | null;
    }>();

  let migrated = 0;
  for (const row of rows.results) {
    const secret =
      row.password_secret ??
      (row.password_plain ? encryptSecret(row.password_plain) : null);
    await db
      .prepare(
        `UPDATE student_accounts
         SET password_secret = ?, password_plain = NULL
         WHERE student_id = ?`,
      )
      .bind(secret, row.student_id)
      .run();
    migrated += 1;
  }
  return migrated;
}

/** Every migration name already recorded in the database. */
export async function appliedMigrations(
  db: Db,
): Promise<string[]> {
  const recorded = await db
    .prepare("SELECT name FROM schema_migrations ORDER BY name")
    .all<{ name: string }>();
  return recorded.results.map((row) => row.name);
}
