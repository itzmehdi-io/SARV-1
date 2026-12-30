import { beforeAll, describe, expect, it } from "vitest";

let serializeSessionCookie: (
  token: string | null,
  maxAgeSeconds: number | null,
  secure: boolean,
) => string;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ serializeSessionCookie } = await import("./session"));
});

describe("session cookie serialization", () => {
  it("includes Max-Age for a remembered session", () => {
    const cookie = serializeSessionCookie("token", 86400, false);
    expect(cookie).toContain("camp_sid=token");
    expect(cookie).toContain("Max-Age=86400");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");
  });

  it("omits Max-Age for a browser-session cookie", () => {
    const cookie = serializeSessionCookie("token", null, true);
    expect(cookie).toContain("camp_sid=token");
    expect(cookie).not.toContain("Max-Age");
    expect(cookie).toContain("Secure");
  });

  it("expires the cookie immediately when clearing it", () => {
    const cookie = serializeSessionCookie(null, 0, false);
    expect(cookie).toContain("camp_sid=");
    expect(cookie).toContain("Max-Age=0");
  });
});
