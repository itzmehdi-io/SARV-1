import { describe, expect, it } from "vitest";
import {
  BASE_ADMIN_ROLES,
  BUILTIN_ADMIN_ROLES,
  canonicalAdminRole,
  normalizeAdminRoles,
} from "./admin-roles";

describe("administrator role vocabulary", () => {
  it("treats حسابدار and حسابداری as the same single role", () => {
    expect(canonicalAdminRole("حسابدار")).toBe("حسابداری");
    expect(canonicalAdminRole("حسابداری")).toBe("حسابداری");
    expect(BUILTIN_ADMIN_ROLES).toContain("حسابداری");
    expect(BUILTIN_ADMIN_ROLES).not.toContain("حسابدار");
    expect(BASE_ADMIN_ROLES).toContain("حسابداری");
    expect(BASE_ADMIN_ROLES).not.toContain("حسابدار");
  });

  it("recognizes an install-created owner with no roles-table row", () => {
    // create-admin historically wrote only the legacy column; the fallback
    // must still surface the primary role for that account.
    expect(normalizeAdminRoles("owner", [])).toEqual(["owner"]);
    expect(normalizeAdminRoles("owner", null)).toEqual(["owner"]);
    expect(normalizeAdminRoles("admin", ["مدیر"])).toEqual(["مدیر"]);
  });

  it("normalizes stored roles and removes the duplicate alias", () => {
    expect(normalizeAdminRoles("admin", ["حسابدار"])).toEqual(["حسابداری"]);
    expect(
      normalizeAdminRoles("admin", ["حسابداری", "حسابدار", "مراقب"]),
    ).toEqual(["حسابداری", "مراقب"]);
  });
});
