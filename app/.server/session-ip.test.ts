import { beforeAll, describe, expect, it } from "vitest";

let clientIp: (request: Request) => string;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ clientIp } = await import("./session"));
});

function requestWith(headers: Record<string, string>): Request {
  return new Request("http://localhost/test", { headers });
}

describe("clientIp (trusts only nginx, direct or behind CDN)", () => {
  it("uses the single X-Forwarded-For value nginx supplies", () => {
    expect(clientIp(requestWith({ "X-Forwarded-For": "203.0.113.7" }))).toBe(
      "203.0.113.7",
    );
  });

  it("ignores a client-spoofed chain head and takes the hop nginx observed", () => {
    // Client sent "1.1.1.1"; nginx appended/replaced with the real peer.
    expect(
      clientIp(
        requestWith({ "X-Forwarded-For": "1.1.1.1, 203.0.113.7" }),
      ),
    ).toBe("203.0.113.7");
  });

  it("never trusts CF-Connecting-IP itself (nginx resolves it in CDN mode)", () => {
    expect(clientIp(requestWith({ "CF-Connecting-IP": "198.51.100.9" }))).toBe(
      "local",
    );
    expect(
      clientIp(
        requestWith({
          "X-Forwarded-For": "203.0.113.7",
          "CF-Connecting-IP": "198.51.100.9",
        }),
      ),
    ).toBe("203.0.113.7");
  });

  it("accepts IPv6 and IPv4-mapped forms from nginx", () => {
    expect(
      clientIp(requestWith({ "X-Forwarded-For": "2001:db8::42" })),
    ).toBe("2001:db8::42");
    expect(
      clientIp(requestWith({ "X-Forwarded-For": "::ffff:203.0.113.7" })),
    ).toBe("203.0.113.7");
  });

  it("rejects malformed forwarding values", () => {
    expect(clientIp(requestWith({ "X-Forwarded-For": "not-an-ip" }))).toBe(
      "local",
    );
    expect(
      clientIp(requestWith({ "X-Forwarded-For": "203.0.113.7, garbage" })),
    ).toBe("local");
    expect(clientIp(requestWith({ "X-Forwarded-For": "999.1.1.1" }))).toBe(
      "local",
    );
  });

  it("returns local when no forwarding header is present", () => {
    expect(clientIp(requestWith({}))).toBe("local");
  });
});
