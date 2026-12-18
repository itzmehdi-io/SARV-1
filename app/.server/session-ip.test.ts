import { beforeAll, describe, expect, it } from "vitest";

let clientIp: (request: Request) => string;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ clientIp } = await import("./session"));
});

function requestWith(headers: Record<string, string>): Request {
  return new Request("http://localhost/test", { headers });
}

describe("clientIp", () => {
  it("prefers the first X-Forwarded-For hop over CF-Connecting-IP", () => {
    expect(
      clientIp(
        requestWith({
          "X-Forwarded-For": "203.0.113.7, 10.0.0.1",
          "CF-Connecting-IP": "198.51.100.9",
        }),
      ),
    ).toBe("203.0.113.7");
  });

  it("falls back to CF-Connecting-IP when no forwarded header exists", () => {
    expect(clientIp(requestWith({ "CF-Connecting-IP": "198.51.100.9" }))).toBe(
      "198.51.100.9",
    );
  });

  it("returns local when neither header is present", () => {
    expect(clientIp(requestWith({}))).toBe("local");
  });
});
