import { describe, expect, it } from "vitest";
import type { AdminSessionUser, StudentSessionUser } from "./types";
import { canPunchPass, resolvePassAccess } from "./pass-access";

const student = (id: string): StudentSessionUser => ({
  role: "student",
  sessionId: "session-1",
  studentId: id,
  username: "0012345678",
  firstName: "احمد",
  lastName: "احمدی",
  nationalId: "0012345678",
  seatNo: 12,
  isDefaultPassword: false,
  membershipStart: "2026-01-01",
  membershipEnd: "2026-02-01",
  cardToken: "token-of-" + id,
});

const admin: AdminSessionUser = {
  role: "admin",
  sessionId: "session-2",
  adminId: "admin-1",
  username: "admin1",
  displayName: "مدیر کمپ",
  adminRole: "owner",
  adminRoles: ["owner"],
  isPrimary: true,
  isDeveloper: false,
};

describe("resolvePassAccess", () => {
  it("denies visitors without a session", () => {
    expect(resolvePassAccess(null, "student-1")).toBe("guest");
  });

  it("lets a member open their own pass page", () => {
    expect(resolvePassAccess(student("student-1"), "student-1")).toBe("self");
  });

  it("denies a member opening someone else's pass page", () => {
    expect(resolvePassAccess(student("student-1"), "student-2")).toBe("other");
  });

  it("lets an admin open any pass page", () => {
    expect(resolvePassAccess(admin, "student-1")).toBe("admin");
    expect(resolvePassAccess(admin, "student-2")).toBe("admin");
  });

  it("only allows punching for admins and the owner", () => {
    expect(canPunchPass("admin")).toBe(true);
    expect(canPunchPass("self")).toBe(true);
    expect(canPunchPass("other")).toBe(false);
    expect(canPunchPass("guest")).toBe(false);
  });
});
