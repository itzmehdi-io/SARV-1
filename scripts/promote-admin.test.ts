import { describe, expect, it } from "vitest";
import { openSqlite, type SqliteDb } from "../app/.server/db/sqlite.ts";
import {
  formatOperatorAdmins,
  listOperatorAdmins,
  promoteAdminToOwner,
} from "./promote-admin.ts";

/**
 * Primary-admin lockout recovery (`sarv promote-admin`).
 *
 * The state that locks a site out: a hidden active owner exists (the panel
 * filters the owner row out for non-owners, so the operator sees no primary
 * admin and the repair migrations correctly do nothing), while the admin
 * who actually signs in is a plain «مدیر». Promoting that named admin from
 * the server shell must make them owner in both role representations
 * without touching anyone else.
 */

function seedDb(): SqliteDb {
  const db = openSqlite({ path: ":memory:" });
  db.raw.exec(`
    CREATE TABLE admins (
      id TEXT PRIMARY KEY NOT NULL,
      username TEXT NOT NULL,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      last_login_at TEXT
    );
    CREATE UNIQUE INDEX admins_username_uq ON admins (username);
    CREATE TABLE admin_roles (
      admin_id TEXT NOT NULL REFERENCES admins(id) ON DELETE CASCADE,
      role TEXT NOT NULL,
      assigned_at TEXT NOT NULL,
      PRIMARY KEY (admin_id, role)
    );
    INSERT INTO admins VALUES
      ('hidden-owner', 'hidden', 'Hidden Owner', 'hash-hidden', 'owner', 1, '2026-01-01T00:00:00.000Z', NULL),
      ('plain-admin', 'operator', 'Operator', 'hash-operator', 'admin', 1, '2026-01-02T00:00:00.000Z', NULL),
      ('inactive-admin', 'retired', 'Retired', 'hash-retired', 'admin', 0, '2026-01-03T00:00:00.000Z', NULL);
    INSERT INTO admin_roles VALUES
      ('hidden-owner', 'owner', '2026-01-01T00:00:00.000Z'),
      ('plain-admin', 'مدیر', '2026-01-02T00:00:00.000Z');
  `);
  return db;
}

describe("promote-admin recovery", () => {
  it("lists every admin including the hidden owner, without passwords", async () => {
    const db = seedDb();
    try {
      const admins = await listOperatorAdmins(db);
      expect(admins.map((a) => a.username)).toEqual([
        "hidden",
        "operator",
        "retired",
      ]);
      expect(admins[0]).toMatchObject({
        role: "owner",
        roles: ["owner"],
        isActive: true,
      });
      expect(admins[1]).toMatchObject({ role: "admin", roles: ["مدیر"] });
      const printed = formatOperatorAdmins(admins);
      expect(printed).toContain("hidden");
      expect(printed).not.toContain("hash-");
    } finally {
      db.raw.close();
    }
  });

  it("promotes the named admin to owner in both tables, others untouched", async () => {
    const db = seedDb();
    try {
      const admins = await promoteAdminToOwner(
        db,
        "OPERATOR", // case-insensitive, like login
        "2026-12-29T00:00:00.000Z",
      );
      const byName = new Map(admins.map((a) => [a.username, a]));
      expect(byName.get("operator")).toMatchObject({
        role: "owner",
        isActive: true,
      });
      expect(byName.get("operator")?.roles).toContain("owner");
      // The pre-existing «مدیر» row is kept, not clobbered.
      expect(byName.get("operator")?.roles).toContain("مدیر");
      // Hidden owner and inactive admin are exactly as they were.
      expect(byName.get("hidden")).toMatchObject({
        role: "owner",
        roles: ["owner"],
        isActive: true,
      });
      expect(byName.get("retired")).toMatchObject({
        role: "admin",
        roles: [],
        isActive: false,
      });
    } finally {
      db.raw.close();
    }
  });

  it("is idempotent and reactivates a promoted inactive admin", async () => {
    const db = seedDb();
    try {
      await promoteAdminToOwner(db, "retired");
      const admins = await promoteAdminToOwner(db, "retired");
      const retired = admins.find((a) => a.username === "retired");
      expect(retired).toMatchObject({ role: "owner", isActive: true });
      expect(retired?.roles.filter((r) => r === "owner")).toHaveLength(1);
    } finally {
      db.raw.close();
    }
  });

  it("recreates a missing admin_roles table (recorded-but-ineffective migration)", async () => {
    const db = seedDb();
    try {
      db.raw.exec("DROP TABLE admin_roles");
      const admins = await promoteAdminToOwner(db, "operator");
      const operator = admins.find((a) => a.username === "operator");
      expect(operator).toMatchObject({ role: "owner", roles: ["owner"] });
    } finally {
      db.raw.close();
    }
  });

  it("refuses an unknown username and names the existing admins", async () => {
    const db = seedDb();
    try {
      await expect(promoteAdminToOwner(db, "nobody")).rejects.toThrow(
        /no admin named "nobody".*hidden, operator, retired/,
      );
      // Nothing changed on the failed attempt.
      const admins = await listOperatorAdmins(db);
      expect(admins.find((a) => a.username === "operator")?.role).toBe("admin");
    } finally {
      db.raw.close();
    }
  });
});
