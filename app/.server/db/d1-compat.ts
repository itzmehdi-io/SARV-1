import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import Database from "better-sqlite3";
import type { Database as SqliteDatabase } from "better-sqlite3";

/**
 * A D1-shaped facade over a local SQLite file.
 *
 * The app talks to Cloudflare D1 through one small surface —
 * `prepare(...).bind(...).first()/all()/run()` plus `batch()` — spread across
 * ~170 call sites. Rather than rewrite every one of them for a self-hosted
 * server, this module reproduces that surface on top of better-sqlite3, so the
 * service layer keeps compiling and behaving exactly as it did on Workers.
 *
 * Only the parts D1 actually guarantees here are mirrored:
 *  - `bind()` returns a new statement (statements are immutable),
 *  - `first()` yields the row or `null`,
 *  - `all()` yields `{ results, success, meta }`,
 *  - `run()` yields `meta.changes` / `meta.last_row_id`,
 *  - `batch()` runs every statement inside one transaction, all-or-nothing.
 */

export type D1Meta = {
  /** Rows inserted, updated or deleted by the last `run()`. */
  changes: number;
  last_row_id: number;
  duration: number;
};

export type D1Result<T> = {
  results: T[];
  success: boolean;
  meta: D1Meta;
};

export interface D1PreparedStatement {
  bind(...params: unknown[]): D1PreparedStatement;
  first<T>(column?: string): Promise<T | null>;
  all<T>(): Promise<D1Result<T>>;
  run(): Promise<D1Result<never>>;
}

export interface D1DatabaseCompat {
  prepare(sql: string): D1PreparedStatement;
  /** Runs every statement in one transaction; any failure rolls all of them back. */
  batch<T>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]>;
  /** Executes a script of one or more statements, as D1's `exec` does. */
  exec(sql: string): Promise<{ count: number; duration: number }>;
}

type SqliteValue = string | number | bigint | null | Uint8Array;

function meta(changes: number, lastRowId: number, duration = 0): D1Meta {
  return { changes, last_row_id: lastRowId, duration };
}

/**
 * D1 accepts booleans and dates in bindings; better-sqlite3 only accepts a
 * handful of primitives, so normalise the same values the same way instead of
 * letting a service call throw at runtime.
 */
function coerce(value: unknown): SqliteValue {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string") return value;
  if (typeof value === "number") return value;
  if (typeof value === "bigint") return value;
  if (value instanceof Uint8Array) return value;
  throw new TypeError(
    `Unsupported bind value of type ${value === null ? "null" : typeof value}`,
  );
}

class Statement implements D1PreparedStatement {
  // Declared and assigned in the constructor rather than as parameter
  // properties: Node strips TypeScript types without transforming them, and
  // parameter properties need real code emission, which `node script.ts`
  // (used by the db scripts) does not do.
  readonly sql: string;
  private readonly db: SqliteDatabase;
  private readonly params: readonly unknown[];

  constructor(
    db: SqliteDatabase,
    sql: string,
    params: readonly unknown[] = [],
  ) {
    this.db = db;
    this.sql = sql;
    this.params = params;
  }

  bind(...params: unknown[]): D1PreparedStatement {
    return new Statement(this.db, this.sql, params);
  }

  private bound(): SqliteValue[] {
    return this.params.map(coerce);
  }

  async first<T>(column?: string): Promise<T | null> {
    const row = this.db.prepare(this.sql).get(...this.bound()) as
      | Record<string, unknown>
      | undefined;
    if (row === undefined) return null;
    if (column !== undefined) return (row[column] ?? null) as T;
    return row as T;
  }

  async all<T>(): Promise<D1Result<T>> {
    const results = this.db.prepare(this.sql).all(...this.bound()) as T[];
    return { results, success: true, meta: meta(0, 0) };
  }

  async run(): Promise<D1Result<never>> {
    return this.runSync();
  }

  /** Synchronous core, used by `run()` and by `batch()`'s transaction. */
  runSync(): D1Result<never> {
    const info = this.db.prepare(this.sql).run(...this.bound());
    return {
      results: [],
      success: true,
      meta: meta(
        Number(info.changes),
        typeof info.lastInsertRowid === "bigint"
          ? Number(info.lastInsertRowid)
          : info.lastInsertRowid,
      ),
    };
  }
}

export class SqliteDatabaseCompat implements D1DatabaseCompat {
  private readonly db: SqliteDatabase;

  constructor(db: SqliteDatabase) {
    this.db = db;
  }

  prepare(sql: string): D1PreparedStatement {
    return new Statement(this.db, sql);
  }

  // `async` so a constraint failure surfaces as a rejected promise the way
  // D1's batch() does, instead of throwing synchronously at the call site.
  async batch<T>(
    statements: D1PreparedStatement[],
  ): Promise<D1Result<T>[]> {
    const list = statements.map((statement) => {
      if (!(statement instanceof Statement)) {
        throw new TypeError("batch() expects statements built by prepare()");
      }
      return statement;
    });
    // better-sqlite3 nests transactions as SAVEPOINTs, so an inner batch inside
    // an outer transaction still rolls back only its own statements.
    const transaction = this.db.transaction(() =>
      list.map((statement) => statement.runSync()),
    );
    return transaction() as D1Result<T>[];
  }

  async exec(sql: string): Promise<{ count: number; duration: number }> {
    const started = Date.now();
    this.db.exec(sql);
    return { count: 0, duration: Date.now() - started };
  }

  /** Escape hatch for code that needs the driver itself (backup, pragmas). */
  get raw(): SqliteDatabase {
    return this.db;
  }
}

export type OpenOptions = {
  /** `:memory:` is fine for tests; a path is what a server uses. */
  path?: string;
  /** WAL keeps readers unblocked while a write is in flight. */
  wal?: boolean;
  /** How long a statement waits for a competing writer before failing. */
  busyTimeoutMs?: number;
};

/**
 * Opens a SQLite file with the pragmas D1 has on by default: enforced foreign
 * keys, plus WAL and a busy timeout so a self-hosted server behaves under
 * concurrent requests.
 */
export function openSqlite(options: OpenOptions = {}): SqliteDatabaseCompat {
  const { path = ":memory:", wal = true, busyTimeoutMs = 5_000 } = options;
  if (path !== ":memory:") {
    // The file may not exist yet and neither may its parent directory — a
    // fresh checkout running `db:migrate` must not have to `mkdir` first.
    mkdirSync(dirname(path), { recursive: true });
  }
  const db = new Database(path);
  db.pragma("foreign_keys = ON");
  const busyTimeout = Number.isFinite(busyTimeoutMs)
    ? Math.max(0, Math.floor(busyTimeoutMs))
    : 5_000;
  db.pragma(`busy_timeout = ${busyTimeout}`);
  if (wal && path !== ":memory:") db.pragma("journal_mode = WAL");
  return new SqliteDatabaseCompat(db);
}
