import { describe, expect, it } from "vitest";
import { parseJalaliDateString, resolveReportRange } from "./date";
import { searchLikePattern } from "./persian";

describe("searchLikePattern", () => {
  it("normalizes Arabic-script variants and Persian digits like name_norm", () => {
    expect(searchLikePattern("علي ۱۲۳")).toBe("%علی 123%");
  });

  it("escapes LIKE wildcards so % cannot list everyone", () => {
    expect(searchLikePattern("%_\\")).toBe("%\\%\\_\\\\%");
  });
});

describe("parseJalaliDateString bounds", () => {
  it("returns null instead of throwing for out-of-range years", () => {
    expect(parseJalaliDateString("9999/01/01")).toBeNull();
    expect(parseJalaliDateString("3178/01/01")).toBeNull();
  });

  it("still parses a normal Jalali date", () => {
    expect(parseJalaliDateString("1405/09/27")).toBe("2026-12-18");
  });
});

describe("resolveReportRange", () => {
  it("caps an accidental multi-year range to 366 days", () => {
    const params = new URLSearchParams({ from: "2000-01-01", to: "2026-12-18" });
    const { from, to } = resolveReportRange(params, "2026-12-18");
    expect(to).toBe("2026-12-18");
    expect(from).toBe("2025-12-18");
  });
});
