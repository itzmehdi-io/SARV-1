import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openSqlite, type SqliteDb } from "./sqlite";

// In-memory databases keep the test run from writing a password-key file into
// the working tree.
process.env.DATABASE_PATH ??= ":memory:";
import { appliedMigrations, listMigrations, migrate } from "./migrate";

const MIGRATION_NAMES = [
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
  "0011_encrypt_student_passwords.sql",
  "0012_support_tickets.sql",
  "0013_support_ticket_reads.sql",
  "0014_support_ticket_category.sql",
  "0015_support_ticket_attachments.sql",
  "0016_support_ticket_status_events.sql",
  "0017_admin_roles_and_technical_reports.sql",
  "0018_primary_admin_role.sql",
  "0019_active_primary_admin.sql",
];

const TABLES = [
  "students",
  "student_accounts",
  "admins",
  "sessions",
  "attendance_sessions",
  "payments",
  "audit_logs",
  "settings",
  "registration_requests",
  "receipt_files",
  "admin_messages",
  "support_tickets",
  "support_ticket_messages",
  "support_ticket_attachments",
  "support_ticket_status_events",
  "admin_roles",
  "custom_admin_roles",
  "technical_reports",
  "technical_report_messages",
];

async function tableNames(db: SqliteDb): Promise<string[]> {
  const rows = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all<{ name: string }>();
  return rows.results.map((row) => row.name);
}

async function indexNames(db: SqliteDb): Promise<string[]> {
  const rows = await db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all<{ name: string }>();
  return rows.results.map((row) => row.name);
}

async function seedStudent(
  db: SqliteDb,
  id: string,
  seatNo: number,
  nationalId = id,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO students
         (id, national_id, first_name, last_name, name_norm, name_sort_key,
          phone, grade, school, seat_no, is_active, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    )
    .bind(
      id,
      nationalId,
      "علی",
      "احمدی",
      "علی احمدی",
      "احمدی علی",
      "09120000000",
      "دوازدهم",
      "دبیرستان تست",
      seatNo,
      "2026-12-08T00:00:00.000Z",
      "2026-12-08T00:00:00.000Z",
    )
    .run();
}

describe("migrate", () => {
  let db: SqliteDb;

  beforeEach(async () => {
    db = openSqlite();
    await migrate(db);
  });

  afterEach(() => db.raw.close());

  it("ships every migration file and applies them in order", async () => {
    expect(listMigrations().map((m) => m.name)).toEqual(MIGRATION_NAMES);
    expect(await appliedMigrations(db)).toEqual(MIGRATION_NAMES);
  });

  it("is idempotent — a second run applies nothing", async () => {
    expect(await migrate(db)).toEqual([]);
    expect(await appliedMigrations(db)).toEqual(MIGRATION_NAMES);
  });

  it("creates every table the services query", async () => {
    const tables = await tableNames(db);
    for (const table of TABLES) expect(tables).toContain(table);
    expect(tables).toContain("schema_migrations");
  });

  it("creates the uniqueness guards the app relies on", async () => {
    const indexes = await indexNames(db);
    expect(indexes).toContain("students_national_id_uq");
    expect(indexes).toContain("students_seat_active_uq");
    expect(indexes).toContain("attendance_student_date_slot_uq");
    expect(indexes).toContain("registration_requests_pending_uq");
    expect(indexes).toContain("students_card_token_uq");
  });

  it("seeds settings and drops the key removed by 0010", async () => {
    const rows = await db
      .prepare("SELECT key FROM settings ORDER BY key")
      .all<{ key: string }>();
    const keys = rows.results.map((row) => row.key);

    expect(keys).toContain("camp_name");
    expect(keys).toContain("timezone");
    expect(keys).toContain("require_attendance_approval");
    expect(keys).not.toContain("public_only_present");
    expect(keys.length).toBe(6);
  });

  it("keeps password_plain, which 0004 dropped and 0007 restored, and adds password_secret", async () => {
    const columns = await db
      .prepare("SELECT name FROM pragma_table_info('student_accounts')")
      .all<{ name: string }>();
    const names = columns.results.map((c) => c.name);
    expect(names).toContain("password_plain");
    expect(names).toContain("password_secret");
  });

  it("encrypts legacy password_plain rows into password_secret and blanks the plaintext", async () => {
    await seedStudent(db, "s1", 1);
    await db
      .prepare(
        `INSERT INTO student_accounts
           (student_id, username, password_hash, password_plain, is_default_password)
         VALUES (?, ?, ?, ?, 1)`,
      )
      .bind("s1", "s1-user", "hash", "secret-pass")
      .run();

    await migrate(db);

    const row = await db
      .prepare(
        "SELECT password_plain, password_secret FROM student_accounts WHERE student_id = ?",
      )
      .bind("s1")
      .first<{
        password_plain: string | null;
        password_secret: string | null;
      }>();
    expect(row?.password_plain).toBeNull();
    expect(row?.password_secret).toMatch(/^v1\./);
    expect(row?.password_secret).not.toContain("secret-pass");

    const { decryptSecret } = await import("../password-vault");
    expect(decryptSecret(row?.password_secret)).toBe("secret-pass");
  });
});

describe("0018 primary admin role repair", () => {
  let db: SqliteDb;

  beforeEach(async () => {
    db = openSqlite();
    await migrate(db);
  });

  afterEach(() => db.raw.close());

  async function seedAdmin(
    id: string,
    role: string,
    createdAt: string,
    roleRows: string[] = [],
    isActive = 1,
  ): Promise<void> {
    await db
      .prepare(
        `INSERT INTO admins
           (id, username, display_name, password_hash, role, is_active, created_at)
         VALUES (?, ?, ?, 'hash', ?, ?, ?)`,
      )
      .bind(id, id, id, role, isActive, createdAt)
      .run();
    for (const row of roleRows) {
      await db
        .prepare(
          "INSERT INTO admin_roles (admin_id, role, assigned_at) VALUES (?, ?, ?)",
        )
        .bind(id, row, createdAt)
        .run();
    }
  }

  async function runRepair(
    name = "0018_primary_admin_role.sql",
  ): Promise<void> {
    const migration = listMigrations().find((m) => m.name === name);
    expect(migration).toBeDefined();
    await db.exec(migration!.sql);
  }

  async function rolesOf(id: string): Promise<string[]> {
    const rows = await db
      .prepare(
        "SELECT role FROM admin_roles WHERE admin_id = ? ORDER BY rowid ASC",
      )
      .bind(id)
      .all<{ role: string }>();
    return rows.results.map((row) => row.role);
  }

  it("promotes the install-created sole admin left with only the base role", async () => {
    // The reported live state: sole admin from install time, legacy column
    // 'admin', 0017 backfill gave only «مدیر» — nobody could manage admins.
    await seedAdmin("install-admin", "admin", "2026-12-28T00:00:00.000Z", [
      "مدیر",
    ]);

    await runRepair();

    const row = await db
      .prepare("SELECT role FROM admins WHERE id = 'install-admin'")
      .first<{ role: string }>();
    expect(row?.role).toBe("owner");
    expect(await rolesOf("install-admin")).toContain("owner");

    // Idempotent: running it again changes nothing.
    await runRepair();
    expect(
      (await rolesOf("install-admin")).filter((role) => role === "owner"),
    ).toHaveLength(1);
  });

  it("backfills the owner row for a fresh create-admin owner", async () => {
    await seedAdmin("install-admin", "owner", "2026-12-28T00:00:00.000Z");

    await runRepair();

    expect(await rolesOf("install-admin")).toEqual(["owner"]);
  });

  it("leaves a site that already has an owner untouched", async () => {
    await seedAdmin("owner-admin", "owner", "2026-12-28T00:00:00.000Z", [
      "owner",
    ]);
    await seedAdmin("second-admin", "admin", "2026-12-29T00:00:00.000Z", [
      "مراقب",
    ]);

    await runRepair();

    const row = await db
      .prepare("SELECT role FROM admins WHERE id = 'second-admin'")
      .first<{ role: string }>();
    expect(row?.role).toBe("admin");
    expect(await rolesOf("second-admin")).toEqual(["مراقب"]);
  });

  it("0019 promotes the earliest active admin when the only owner is inactive", async () => {
    await seedAdmin("old-owner", "owner", "2026-12-20T00:00:00.000Z", ["owner"], 0);
    await seedAdmin("install-admin", "admin", "2026-12-28T00:00:00.000Z", ["مدیر"]);

    await runRepair("0019_active_primary_admin.sql");

    const row = await db
      .prepare("SELECT role FROM admins WHERE id = 'install-admin'")
      .first<{ role: string }>();
    expect(row?.role).toBe("owner");
    expect(await rolesOf("install-admin")).toContain("owner");
  });

  it("0019 ignores an orphan owner role row left by a deleted admin", async () => {
    await seedAdmin("install-admin", "admin", "2026-12-28T00:00:00.000Z", ["مدیر"]);
    // Orphans only arise with FK enforcement off (restores, manual edits).
    await db.exec("PRAGMA foreign_keys = OFF");
    await db.exec(
      "INSERT INTO admin_roles (admin_id, role, assigned_at) VALUES ('deleted-admin', 'owner', '2026-12-20')",
    );
    await db.exec("PRAGMA foreign_keys = ON");

    await runRepair("0019_active_primary_admin.sql");

    const row = await db
      .prepare("SELECT role FROM admins WHERE id = 'install-admin'")
      .first<{ role: string }>();
    expect(row?.role).toBe("owner");
    expect(await rolesOf("deleted-admin")).toEqual([]);
  });

  it("0019 leaves a site with an active owner untouched", async () => {
    await seedAdmin("owner-admin", "owner", "2026-12-28T00:00:00.000Z", ["owner"]);
    await seedAdmin("second-admin", "admin", "2026-12-29T00:00:00.000Z", ["مراقب"]);

    await runRepair("0019_active_primary_admin.sql");

    const row = await db
      .prepare("SELECT role FROM admins WHERE id = 'second-admin'")
      .first<{ role: string }>();
    expect(row?.role).toBe("admin");
    expect(await rolesOf("second-admin")).toEqual(["مراقب"]);
  });
});

describe("SQLite adapter", () => {
  let db: SqliteDb;

  beforeEach(async () => {
    db = openSqlite();
    await migrate(db);
  });

  afterEach(() => db.raw.close());

  it("first() returns the row, or null when there is none", async () => {
    await seedStudent(db, "s1", 1);

    const found = await db
      .prepare("SELECT id, seat_no FROM students WHERE id = ?")
      .bind("s1")
      .first<{ id: string; seat_no: number }>();
    expect(found).toEqual({ id: "s1", seat_no: 1 });

    const missing = await db
      .prepare("SELECT id FROM students WHERE id = ?")
      .bind("nope")
      .first();
    expect(missing).toBeNull();
  });

  it("all() returns D1's { results, success, meta } envelope", async () => {
    await seedStudent(db, "s1", 1);
    await seedStudent(db, "s2", 2);

    const result = await db
      .prepare("SELECT id FROM students ORDER BY id")
      .all<{ id: string }>();
    expect(result.success).toBe(true);
    expect(result.results.map((row) => row.id)).toEqual(["s1", "s2"]);
    expect(result.meta.changes).toBe(0);
  });

  it("run() reports meta.changes the way the services read it", async () => {
    const insert = await db
      .prepare(
        "INSERT INTO students (id, national_id, first_name, last_name, name_norm, name_sort_key, seat_no, is_active, created_at, updated_at) VALUES (?, ?, 'a', 'b', 'a b', 'b a', ?, 1, 'x', 'x')",
      )
      .bind("s1", "n1", 1)
      .run();
    expect(insert.meta.changes).toBe(1);
    expect(insert.meta.last_row_id).toBeGreaterThan(0);

    const miss = await db
      .prepare("UPDATE students SET grade = 'دهم' WHERE id = ?")
      .bind("absent")
      .run();
    expect(miss.meta.changes).toBe(0);
  });

  it("bind() returns a new statement instead of mutating the original", async () => {
    await seedStudent(db, "s1", 1);
    await seedStudent(db, "s2", 2);

    const base = db.prepare("SELECT id FROM students WHERE id = ?");
    const first = await base.bind("s1").first<{ id: string }>();
    const second = await base.bind("s2").first<{ id: string }>();

    expect(first?.id).toBe("s1");
    expect(second?.id).toBe("s2");
    // bind() handed back a different object, so the original is still unbound
    // (running it fails the same way D1 fails an unbound statement).
    expect(base.bind("s1")).not.toBe(base);
    await expect(base.first()).rejects.toThrow();
  });

  it("coerces booleans and dates the way D1 accepts them", async () => {
    const insert = await db
      .prepare(
        "INSERT INTO students (id, national_id, first_name, last_name, name_norm, name_sort_key, phone, seat_no, is_active, created_at, updated_at) VALUES (?, ?, 'a', 'b', 'a b', 'b a', ?, 1, ?, ?, ?)",
      )
      .bind(
        "s1",
        "n1",
        undefined,
        true,
        new Date("2026-12-08T10:00:00.000Z"),
        "2026-12-08T10:00:00.000Z",
      )
      .run();
    expect(insert.meta.changes).toBe(1);

    const row = await db
      .prepare("SELECT is_active, created_at, phone FROM students WHERE id = ?")
      .bind("s1")
      .first<{ is_active: number; created_at: string; phone: string | null }>();
    expect(row).toMatchObject({
      is_active: 1,
      created_at: "2026-12-08T10:00:00.000Z",
      phone: null,
    });
  });

  it("batch() is all-or-nothing", async () => {
    await seedStudent(db, "s1", 1);

    const ok = db
      .prepare(
        "INSERT INTO students (id, national_id, first_name, last_name, name_norm, name_sort_key, seat_no, is_active, created_at, updated_at) VALUES (?, ?, 'a', 'b', 'a b', 'b a', ?, 1, 'x', 'x')",
      )
      .bind("s2", "n2", 2);
    const duplicate = db
      .prepare(
        "INSERT INTO students (id, national_id, first_name, last_name, name_norm, name_sort_key, seat_no, is_active, created_at, updated_at) VALUES (?, ?, 'a', 'b', 'a b', 'b a', ?, 1, 'x', 'x')",
      )
      .bind("s3", "n3", 1); // seat 1 is taken by s1

    await expect(db.batch([ok, duplicate])).rejects.toThrow();

    const rows = await db
      .prepare("SELECT id FROM students ORDER BY id")
      .all<{ id: string }>();
    expect(rows.results.map((row) => row.id)).toEqual(["s1"]);
  });

  it("batch() returns one result per statement with its own changes", async () => {
    const statements = [1, 2, 3].map((seat) =>
      db
        .prepare(
          "INSERT INTO students (id, national_id, first_name, last_name, name_norm, name_sort_key, seat_no, is_active, created_at, updated_at) VALUES (?, ?, 'a', 'b', 'a b', 'b a', ?, 1, 'x', 'x')",
        )
        .bind(`s${seat}`, `n${seat}`, seat),
    );

    const results = await db.batch(statements);
    expect(results).toHaveLength(3);
    expect(results.every((result) => result.meta.changes === 1)).toBe(true);
  });

  it("enforces foreign keys, as D1 does", async () => {
    await expect(
      db
        .prepare(
          "INSERT INTO attendance_sessions (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at) VALUES ('a', 'ghost', '2026-12-08', 1, 'x', 'self', 'approved', 'x', 'x')",
        )
        .run(),
    ).rejects.toThrow(/FOREIGN KEY/i);
  });

  it("enforces the schema's CHECK and UNIQUE guards", async () => {
    await seedStudent(db, "s1", 1, "n1");

    // same seat, still active → unique partial index
    await expect(seedStudent(db, "s2", 1, "n2")).rejects.toThrow();
    // same national id → unique index
    await expect(seedStudent(db, "s3", 3, "n1")).rejects.toThrow();

    // exit must be after entry
    await db
      .prepare(
        "INSERT INTO attendance_sessions (id, student_id, local_date, slot, entry_at, exit_at, entry_source, exit_source, entry_status, exit_status, created_at, updated_at) VALUES ('ok', 's1', '2026-12-08', 1, '2026-12-08T08:00:00.000Z', '2026-12-08T12:00:00.000Z', 'self', 'self', 'approved', 'approved', 'x', 'x')",
      )
      .run();
    await expect(
      db
        .prepare(
          "INSERT INTO attendance_sessions (id, student_id, local_date, slot, entry_at, exit_at, entry_source, exit_source, entry_status, exit_status, created_at, updated_at) VALUES ('bad', 's1', '2026-12-08', 2, '2026-12-08T12:00:00.000Z', '2026-12-08T08:00:00.000Z', 'self', 'self', 'approved', 'approved', 'x', 'x')",
        )
        .run(),
    ).rejects.toThrow();

    // one row per (student, date, slot)
    await expect(
      db
        .prepare(
          "INSERT OR IGNORE INTO attendance_sessions (id, student_id, local_date, slot, entry_at, entry_source, entry_status, created_at, updated_at) VALUES ('dup', 's1', '2026-12-08', 1, '2026-12-08T09:00:00.000Z', 'self', 'approved', 'x', 'x')",
        )
        .run(),
    ).resolves.toMatchObject({ meta: { changes: 0 } });
  });

  it("exec() runs a multi-statement script", async () => {
    await db.exec(
      "CREATE TABLE probe (a TEXT); INSERT INTO probe (a) VALUES ('x'), ('y');",
    );
    const rows = await db.prepare("SELECT COUNT(*) AS n FROM probe").first<{
      n: number;
    }>();
    expect(rows?.n).toBe(2);
  });
});
