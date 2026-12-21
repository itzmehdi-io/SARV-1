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
 *
 * Snapshots are written with mode 0600 into a 0700 ./backups directory. By
 * default only the 10 newest snapshots are kept; set BACKUP_KEEP=0 to keep all
 * of them (e.g. for an external retention job).
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { openSqlite } from "../app/.server/db/sqlite.ts";

const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
const source =
  configured === ":memory:" ? configured : resolve(process.cwd(), configured);
const dir = resolve(process.cwd(), "backups");
mkdirSync(dir, { recursive: true, mode: 0o700 });
chmodSync(dir, 0o700);

if (configured === ":memory:") {
  console.error("cannot back up an in-memory database; set DATABASE_PATH to a file");
  process.exit(1);
}
if (!existsSync(source)) {
  console.error(`database not found: ${source}`);
  process.exit(1);
}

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

  // Keep a small, bounded history so encrypted snapshots do not accumulate
  // forever. Only files this script created are considered.
  const configuredKeep = process.env.BACKUP_KEEP;
  const keep =
    configuredKeep === undefined
      ? 10
      : Math.max(0, Math.floor(Number(configuredKeep) || 0));
  if (keep > 0) {
    const backups = readdirSync(dir)
      .filter((name) => /^camp-attendance-.*\.db$/.test(name))
      .map((name) => ({ name, mtime: statSync(join(dir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    for (const old of backups.slice(keep)) {
      unlinkSync(join(dir, old.name));
    }
  }
} catch (error) {
  console.error("✗ backup failed:", error);
  process.exitCode = 1;
} finally {
  db.raw.close();
}
