import { beforeAll, describe, expect, it } from "vitest";

let isSameOrigin: (request: Request) => boolean;
let getParam: (url: URL, key: string, fallback?: string) => string;

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ isSameOrigin, getParam } = await import("./guards"));
});

function post(headers: Record<string, string> = {}, method = "POST") {
  return new Request("https://camp.example/admin/students", {
    method,
    headers,
  });
}

describe("isSameOrigin (CSRF guard for mutations)", () => {
  it("never blocks safe methods", () => {
    for (const method of ["GET", "HEAD", "OPTIONS"]) {
      expect(
        isSameOrigin(post({ Origin: "https://evil.example" }, method)),
      ).toBe(true);
    }
  });

  it("allows a mutation whose Origin host matches the request host", () => {
    expect(isSameOrigin(post({ Origin: "https://camp.example" }))).toBe(true);
  });

  it("blocks a mutation from another origin or with an unparsable Origin", () => {
    expect(isSameOrigin(post({ Origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(post({ Origin: "not a url" }))).toBe(false);
  });

  it("falls back to Sec-Fetch-Site when there is no Origin", () => {
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "cross-site" }))).toBe(false);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "same-site" }))).toBe(false);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    // Fail closed: "none" and missing metadata are not proof of same origin.
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "none" }))).toBe(false);
  });

  it("refuses explicit null and non-browser clients with no origin metadata", () => {
    expect(isSameOrigin(post({ Origin: "null" }))).toBe(false);
    expect(isSameOrigin(post())).toBe(false);
  });
});

describe("getParam", () => {
  it("trims, and uses the fallback for a missing key", () => {
    const url = new URL("https://camp.example/?q=%20hello%20");
    expect(getParam(url, "q")).toBe("hello");
    expect(getParam(url, "missing")).toBe("");
    expect(getParam(url, "missing", " fb ")).toBe("fb");
  });
});
