import { afterEach, describe, expect, it } from "vitest";
import { isAllowedOrigin, normalizeOrigin, publicOrigin } from "./origin";
import { isSameOrigin } from "./guards";

const saved = {
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN,
  APP_ORIGIN: process.env.APP_ORIGIN,
};

afterEach(() => {
  if (saved.PUBLIC_ORIGIN === undefined) delete process.env.PUBLIC_ORIGIN;
  else process.env.PUBLIC_ORIGIN = saved.PUBLIC_ORIGIN;
  if (saved.APP_ORIGIN === undefined) delete process.env.APP_ORIGIN;
  else process.env.APP_ORIGIN = saved.APP_ORIGIN;
});

function post(headers: Record<string, string>): Request {
  return new Request("https://rendan.pannexo.ir/admin", {
    method: "POST",
    headers,
  });
}

describe("origin helpers", () => {
  it("normalises only http/https origins", () => {
    expect(normalizeOrigin("https://Example.com:443/x")).toBe(
      "https://example.com",
    );
    expect(normalizeOrigin("javascript:alert(1)")).toBeNull();
    expect(normalizeOrigin("not a url")).toBeNull();
  });

  it("uses configured origins as an allow-list when set", () => {
    process.env.PUBLIC_ORIGIN = "https://rendan.pannexo.ir";
    expect(isAllowedOrigin("https://rendan.pannexo.ir", null)).toBe(true);
    expect(isAllowedOrigin("https://evil.example", "https://rendan.pannexo.ir")).toBe(
      false,
    );
  });

  it("publicOrigin prefers the configured origin", () => {
    process.env.PUBLIC_ORIGIN = "https://rendan.pannexo.ir";
    const req = new Request("http://internal:3000/me");
    expect(publicOrigin(req)).toBe("https://rendan.pannexo.ir");
    delete process.env.PUBLIC_ORIGIN;
    expect(publicOrigin(req)).toBe("http://internal:3000");
  });
});

describe("isSameOrigin (fail closed)", () => {
  it("allows matching Origin", () => {
    process.env.PUBLIC_ORIGIN = "https://rendan.pannexo.ir";
    expect(
      isSameOrigin(post({ Origin: "https://rendan.pannexo.ir" })),
    ).toBe(true);
  });

  it("rejects cross-origin and opaque origins", () => {
    process.env.PUBLIC_ORIGIN = "https://rendan.pannexo.ir";
    expect(isSameOrigin(post({ Origin: "https://evil.example" }))).toBe(false);
    expect(isSameOrigin(post({ Origin: "null" }))).toBe(false);
  });

  it("rejects a missing Origin unless Sec-Fetch-Site says same-origin", () => {
    process.env.PUBLIC_ORIGIN = "https://rendan.pannexo.ir";
    expect(isSameOrigin(post({}))).toBe(false);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(post({ "Sec-Fetch-Site": "cross-site" }))).toBe(false);
  });

  it("never blocks safe methods", () => {
    expect(isSameOrigin(new Request("https://rendan.pannexo.ir/"))).toBe(true);
  });
});
