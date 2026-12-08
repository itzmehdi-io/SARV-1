import { resolve } from "node:path";
import { openSqlite } from "./db/d1-compat";

/**
 * The process-wide environment the services read through `env.DB`.
 *
 * On Workers this object came from `cloudflare:workers` and `env.DB` was a D1
 * binding; self-hosted it is a SQLite file behind the D1-compatible adapter,
 * so the ~170 call sites stay untouched. The connection is a module singleton:
 * one file handle per process, opened lazily on first import.
 *
 * `DATABASE_PATH` selects the file (default `data/camp-attendance.db`);
 * `:memory:` gives an empty database, which is what the tests use.
 */
function createEnv() {
  const configured = process.env.DATABASE_PATH ?? "data/camp-attendance.db";
  const path =
    configured === ":memory:" ? configured : resolve(process.cwd(), configured);

  // openSqlite creates the directory when the file is missing.
  return { DB: openSqlite({ path }) };
}

export const env = createEnv();
export type AppEnv = typeof env;

/** The SQLite file this process is bound to, for logs and backup scripts. */
export const DATABASE_PATH =
  process.env.DATABASE_PATH ?? "data/camp-attendance.db";
