/**
 * Writes a consistent snapshot of the app's SQLite database into ./backups.
 *
 * `VACUUM INTO` copies the database as it stands at that moment, so it is safe
 * to run while the server is serving traffic — copying the file by hand is
 * not, because the write-ahead log would be left behind and the copy could
 * miss recent commits.
 *
 * Usage:
 *   node scripts/backup-db.ts
 *   DATABASE_PATH=/srv/camp/app.db node scripts/backup-db.ts
 */
import { chmodSync, mkdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { openSqlite } from "../app/.server/db/d1-compat.ts";

const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
const source =
  configured === ":memory:" ? configured : resolve(process.cwd(), configured);
const dir = resolve(process.cwd(), "backups");
mkdirSync(dir, { recursive: true });

const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const output = join(dir, `camp-attendance-${stamp}.db`);

const db = openSqlite({ path: source });
try {
  const counts = await db
    .prepare(
      "SELECT (SELECT COUNT(*) FROM students) students, (SELECT COUNT(*) FROM attendance_sessions) attendance, (SELECT COUNT(*) FROM admins) admins",
    )
    .first<{ students: number; attendance: number; admins: number }>();

  await db.raw.prepare("VACUUM INTO ?").run(output);

  // The snapshot contains password hashes, receipts and card tokens.
  chmodSync(output, 0o600);
  const bytes = statSync(output).size;
  console.log(`✓ backup written to ${output}`);
  console.log(
    `  ${bytes} bytes — ${counts?.students ?? "?"} students, ${counts?.attendance ?? "?"} attendance rows, ${counts?.admins ?? "?"} admins`,
  );
  console.log(
    `  restore: stop the server first, remove ${source}-wal/-shm if present, then cp ${output} ${source}`,
  );
} catch (error) {
  console.error("✗ backup failed:", error);
  process.exitCode = 1;
} finally {
  db.raw.close();
}
