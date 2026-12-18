import { describe, expect, it } from "vitest";
import { inclusiveDays } from "./date";
import {
  defaultMembershipEnd,
  membershipEndDateText,
  membershipEndText,
  membershipState,
  membershipStatusText,
} from "./membership";

describe("inclusiveDays", () => {
  it("counts both ends of the range", () => {
    expect(inclusiveDays("2026-11-23", "2026-11-23")).toBe(1);
    expect(inclusiveDays("2026-11-23", "2026-11-24")).toBe(2);
    expect(inclusiveDays("2026-11-01", "2026-11-30")).toBe(30);
  });

  it("returns 0 for invalid input", () => {
    expect(inclusiveDays("not-a-date", "2026-11-24")).toBe(0);
  });
});

describe("defaultMembershipEnd", () => {
  it("returns an end date 30 inclusive days from today", () => {
    expect(defaultMembershipEnd("2026-11-23")).toBe("2026-12-22");
    expect(inclusiveDays("2026-11-23", defaultMembershipEnd("2026-11-23"))).toBe(
      30,
    );
  });

  it("crosses month boundaries", () => {
    expect(defaultMembershipEnd("2026-11-30")).toBe("2026-12-29");
  });
});

describe("membershipState", () => {
  it("is none when no end date is set", () => {
    expect(membershipState(null, null, "2026-11-24")).toEqual({
      state: "none",
      daysLeft: null,
    });
  });

  it("is active through the last day", () => {
    expect(membershipState("2026-11-24", "2026-11-24", "2026-11-24")).toEqual({
      state: "active",
      daysLeft: 1,
    });
    expect(membershipState("2026-11-01", "2026-11-30", "2026-11-24")).toEqual({
      state: "active",
      daysLeft: 7,
    });
  });

  it("is expired after the end date", () => {
    expect(membershipState("2026-11-01", "2026-11-23", "2026-11-24")).toEqual({
      state: "expired",
      daysLeft: 0,
    });
  });
});

describe("membership text helpers", () => {
  it("describes remaining, expired and unset validity", () => {
    expect(membershipStatusText("2026-11-01", "2026-11-30", "2026-11-24")).toBe(
      "۷ روز اعتبار باقی مانده",
    );
    expect(membershipStatusText("2026-11-01", "2026-11-23", "2026-11-24")).toBe(
      "اعتبار عضویت به پایان رسیده است",
    );
    expect(membershipStatusText(null, null, "2026-11-24")).toBe(
      "اعتبار عضویت تعیین نشده است",
    );
  });

  it("formats the membership end date in Jalali digits", () => {
    expect(membershipEndText("2026-12-22")).toBe(
      "تاریخ پایان عضویت: ۱۴۰۵/۱۰/۰۱",
    );
    expect(membershipEndText(null)).toBe("تاریخ پایان عضویت تعیین نشده");
    expect(membershipEndDateText("2026-12-22")).toBe("۱۴۰۵/۱۰/۰۱");
    expect(membershipEndDateText(null)).toBe("—");
  });
});

describe("renewalDefaultMembershipEnd", () => {
  it("extends from the current end when renewing early", async () => {
    const { renewalDefaultMembershipEnd } = await import("./membership");
    // 60 days left: default must not cut membership back to today+29.
    expect(renewalDefaultMembershipEnd("2026-12-18", "2027-02-16")).toBe(
      "2027-03-17",
    );
  });
  it("falls back to today when expired or unset", async () => {
    const { renewalDefaultMembershipEnd } = await import("./membership");
    expect(renewalDefaultMembershipEnd("2026-12-18", "2026-12-01")).toBe(
      "2027-01-16",
    );
    expect(renewalDefaultMembershipEnd("2026-12-18", null)).toBe("2027-01-16");
  });
});
