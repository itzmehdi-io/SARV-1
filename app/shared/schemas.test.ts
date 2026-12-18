import { describe, expect, it } from "vitest";
import {
  attendanceCreateSchema,
  attendanceUpdateSchema,
  punchSchema,
} from "./schemas";

describe("24:00 boundary handling", () => {
  it("rejects 24:00 as a punch entry time but allows it as an exit", () => {
    expect(
      punchSchema.safeParse({ action: "entry1", time: "24:00" }).success,
    ).toBe(false);
    expect(
      punchSchema.safeParse({ action: "exit1", time: "24:00" }).success,
    ).toBe(true);
  });

  it("allows an empty punch time so the server can stamp its own clock", () => {
    expect(punchSchema.safeParse({ action: "entry1", time: "" }).success).toBe(
      true,
    );
  });

  it("rejects 24:00 for a manual admin entry time", () => {
    expect(
      attendanceCreateSchema.safeParse({
        studentId: "s1",
        date: "2026-12-18",
        entryTime: "24:00",
      }).success,
    ).toBe(false);
    expect(
      attendanceCreateSchema.safeParse({
        studentId: "s1",
        date: "2026-12-18",
        entryTime: "",
      }).success,
    ).toBe(true);
  });

  it("accepts an empty exit with exitNow on an attendance edit", () => {
    expect(
      attendanceUpdateSchema.safeParse({
        id: "a1",
        entryTime: "08:00",
        exitTime: "",
        exitNow: true,
      }).success,
    ).toBe(true);
  });
});
