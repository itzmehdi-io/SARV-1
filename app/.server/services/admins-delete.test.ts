import { beforeAll, describe, expect, it } from "vitest";
import type { AdminSessionUser } from "~/shared/types";

/**
 * Deleting admins: a primary admin may delete ordinary admins and a
 * redundant second primary admin, but never themselves or the last
 * remaining primary admin. Developers cannot delete primary admins.
 */

let env: typeof import("../env").env;
let service: typeof import("./admins");

function actor(
  adminId: string,
  roles: string[],
  isPrimary: boolean,
  isDeveloper = false,
): AdminSessionUser {
  return {
    role: "admin",
    sessionId: `session-${adminId}`,
    adminId,
    username: adminId,
    displayName: adminId,
    adminRole: roles[0],
    adminRoles: roles,
    isPrimary,
    isDeveloper,
  };
}

async function makeAdmin(
  id: string,
  legacyRole: string,
  roles: string[],
): Promise<void> {
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO admins
       (id, username, display_name, password_hash, role, is_active, created_at)
     VALUES (?, ?, ?, 'x', ?, 1, ?)`,
  )
    .bind(id, id, id, legacyRole, now)
    .run();
  for (const role of roles) {
    await env.DB.prepare(
      "INSERT INTO admin_roles (admin_id, role, assigned_at) VALUES (?, ?, ?)",
    )
      .bind(id, role, now)
      .run();
  }
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  service = await import("./admins");
  await makeAdmin("owner-a", "owner", ["owner"]);
  await makeAdmin("owner-b", "owner", ["owner"]);
  await makeAdmin("plain", "admin", ["مدیر"]);
});

describe("deleteAdmin", () => {
  it("lets a primary admin delete a redundant second primary admin", async () => {
    const result = await service.deleteAdmin(
      "owner-b",
      actor("owner-a", ["owner"], true),
    );
    expect(result.ok).toBe(true);
    const row = await env.DB.prepare("SELECT id FROM admins WHERE id = ?")
      .bind("owner-b")
      .first();
    expect(row).toBeNull();
  });

  it("protects the last remaining primary admin", async () => {
    const result = await service.deleteAdmin(
      "owner-a",
      actor("owner-a", ["owner"], true),
    );
    expect(result.ok).toBe(false);
  });

  it("lets a primary admin delete an ordinary admin", async () => {
    const result = await service.deleteAdmin(
      "plain",
      actor("owner-a", ["owner"], true),
    );
    expect(result.ok).toBe(true);
  });

  it("does not let a developer delete a primary admin", async () => {
    await makeAdmin("owner-c", "owner", ["owner"]);
    const result = await service.deleteAdmin(
      "owner-c",
      actor("dev", ["developer"], false, true),
    );
    expect(result.ok).toBe(false);
  });
});
