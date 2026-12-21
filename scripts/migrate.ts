/**
 * Applies every pending migration from `drizzle/` to the app's SQLite file.
 *
 *   node scripts/migrate.ts
 *   DATABASE_PATH=/srv/camp/app.db node scripts/migrate.ts
 *
 * This is the self-hosted replacement for `wrangler d1 migrations apply`: the
 * migration files are the same, and `schema_migrations` records which ones ran
 * so a second invocation is a no-op.
 */
import { chmodSync } from "node:fs";
import { resolve } from "node:path";
import { openSqlite } from "../app/.server/db/sqlite.ts";
import {
  appliedMigrations,
  listMigrations,
  migrate,
} from "../app/.server/db/migrate.ts";

const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
const path =
  configured === ":memory:" ? configured : resolve(process.cwd(), configured);

const db = openSqlite({ path });

try {
  const applied = await migrate(db);
  const total = listMigrations().length;
  const done = await appliedMigrations(db);

  if (applied.length === 0) {
    console.log(`✓ up to date — ${done.length}/${total} migrations on ${path}`);
  } else {
    console.log(`✓ applied ${applied.length} migration(s) to ${path}`);
    for (const name of applied) console.log(`   + ${name}`);
    console.log(`   ${done.length}/${total} total`);
  }
} catch (error) {
  console.error("✗ migration failed:", error);
  process.exitCode = 1;
} finally {
  // The file holds password hashes, card tokens and encrypted member
  // passwords; keep it private even when created by this script.
  if (path !== ":memory:") chmodSync(path, 0o600);
  db.raw.close();
}
