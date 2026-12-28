import { beforeAll, describe, expect, it } from "vitest";

/**
 * The login page must show the same public announcements as home/register:
 * a closure notice only signed-in members can see arrives too late.
 */

let env: typeof import("../.server/env").env;
let loader: typeof import("./login").loader;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../.server/env"));
  const { migrate } = await import("../.server/db/migrate");
  await migrate(env.DB);
  ({ loader } = await import("./login"));
});

describe("login loader announcements", () => {
  it("returns active public messages for a signed-out visitor", async () => {
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'all', NULL, 1, ?, ?)`,
      ).bind("login-msg-public", "کمپ فردا تعطیل است.", now, now),
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'members', NULL, 1, ?, ?)`,
      ).bind("login-msg-members", "فقط برای اعضا", now, now),
      env.DB.prepare(
        `INSERT INTO admin_messages
           (id, body, label, audience, user_ids, is_active, created_at, updated_at)
         VALUES (?, ?, 'important', 'all', NULL, 0, ?, ?)`,
      ).bind("login-msg-inactive", "غیرفعال", now, now),
    ]);

    const data = await loader({
      request: new Request("http://localhost/login"),
      params: {},
      context: {},
    } as never);

    expect(data.messages.map((message) => message.id)).toEqual([
      "login-msg-public",
    ]);
    expect(data.messages[0].body).toBe("کمپ فردا تعطیل است.");
  });
});
