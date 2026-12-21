// One-off: copies the local D1 (Cloudflare) database into the self-hosted
// SQLite file and records its migrations so `scripts/migrate.ts` is a no-op
// for the old schema. Run once when moving an existing installation off
// Cloudflare. `0011_encrypt_student_passwords.sql` is deliberately NOT
// recorded: migrate.ts must add it and encrypt the legacy plaintext copies.
import { copyFileSync, existsSync, renameSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

// Resolve better-sqlite3 from this package rather than from wherever the
// script happens to be invoked.
const require = createRequire(
  fileURLToPath(new URL("../package.json", import.meta.url)),
);
const Database = require("better-sqlite3");

// Usage: node scripts/import-d1-once.mjs <source.sqlite> [destination.db]
const SRC = process.argv[2];
const DST = process.argv[3] ?? "data/camp-attendance.db";
if (!SRC) {
  console.error("usage: node scripts/import-d1-once.mjs <source.sqlite> [destination.db]");
  process.exit(1);
}

const MIGRATIONS = [
  "0000_init.sql",
  "0001_admin_owner.sql",
  "0002_student_password_plain.sql",
  "0003_registration_membership.sql",
  "0004_drop_password_plain.sql",
  "0005_pending_request_unique.sql",
  "0006_attendance_approval.sql",
  "0007_student_password_plain.sql",
  "0008_admin_messages.sql",
  "0009_admin_message_label.sql",
  "0010_remove_public_only_present.sql",
];

if (!existsSync(SRC)) {
  console.error(`source not found: ${SRC}`);
  process.exit(1);
}
if (resolve(SRC) === resolve(DST)) {
  console.error("source and destination are the same file; refusing");
  process.exit(1);
}
// Validate the source and take a consistent snapshot before touching the
// destination. A plain file copy can miss committed pages still sitting in
// the source's WAL; VACUUM INTO reads through the WAL and writes one file.
const tmp = `${DST}.tmp-import`;
rmSync(tmp, { force: true });
{
  const probe = new Database(SRC, { readonly: true });
  try {
    const integrity = probe.pragma("integrity_check", { simple: true });
    if (integrity !== "ok") throw new Error(`integrity_check: ${integrity}`);
    const tables = new Set(
      probe
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all()
        .map((row) => row.name),
    );
    for (const table of ["students", "attendance_sessions", "admins"]) {
      if (!tables.has(table)) throw new Error(`source is missing table ${table}`);
    }
    probe.prepare("VACUUM INTO ?").run(tmp);
  } finally {
    probe.close();
  }
}
if (existsSync(DST)) {
  const backup = `${DST}.bak-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  copyFileSync(DST, backup);
  for (const suffix of ["-wal", "-shm"]) {
    if (existsSync(DST + suffix)) copyFileSync(DST + suffix, backup + suffix);
  }
  console.log(`existing destination backed up to ${backup}`);
}
for (const suffix of ["-wal", "-shm"]) rmSync(DST + suffix, { force: true });
renameSync(tmp, DST);

const db = new Database(DST);
db.exec(
  "CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY NOT NULL, applied_at TEXT NOT NULL)",
);
const record = db
  .prepare("INSERT OR IGNORE INTO schema_migrations (name, applied_at) VALUES (?, ?)");
const now = new Date().toISOString();
for (const name of MIGRATIONS) record.run(name, now);

const counts = db
  .prepare(
    "SELECT (SELECT COUNT(*) FROM students) students, (SELECT COUNT(*) FROM attendance_sessions) attendance, (SELECT COUNT(*) FROM registration_requests) requests, (SELECT COUNT(*) FROM admins) admins",
  )
  .get();
console.log("imported:", JSON.stringify(counts));
console.log("recorded migrations:", db.prepare("SELECT COUNT(*) c FROM schema_migrations").get().c);
db.close();
