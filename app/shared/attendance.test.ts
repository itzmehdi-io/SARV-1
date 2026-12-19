import { describe, expect, it } from "vitest";
import {
  attendanceStatusLabel,
  buildState,
  isPresentNow,
  isWithinWorkHours,
  nextActionLabel,
  stateToPublicRow,
  type SlotRow,
} from "~/shared/attendance";

const t1 = "2026-11-18T06:00:00.000Z";
const t2 = "2026-11-18T09:00:00.000Z";
const t3 = "2026-11-18T12:00:00.000Z";
const t4 = "2026-11-18T15:00:00.000Z";

function row(slot: number, entryAt: string, exitAt: string | null): SlotRow {
  return { slot, entryAt, exitAt };
}

describe("buildState", () => {
  it("starts with entry1 when no rows exist", () => {
    const state = buildState([]);
    expect(state).toMatchObject({
      entry1: null,
      exit1: null,
      entry2: null,
      exit2: null,
      nextAction: "entry1",
      completed: false,
    });
  });

  it("asks for exit1 after only the first entry", () => {
    const state = buildState([row(1, t1, null)]);
    expect(state.entry1).toBe(t1);
    expect(state.nextAction).toBe("exit1");
    expect(state.pendingAction).toBeNull();
  });

  it("asks for entry2 after the first slot is complete", () => {
    const state = buildState([row(1, t1, t2)]);
    expect(state.nextAction).toBe("entry2");
    expect(state.completed).toBe(false);
  });

  it("asks for exit2 after the second entry", () => {
    const state = buildState([row(1, t1, t2), row(2, t3, null)]);
    expect(state.nextAction).toBe("exit2");
  });

  it("is completed after all four punches", () => {
    const state = buildState([row(1, t1, t2), row(2, t3, t4)]);
    expect(state).toMatchObject({
      entry1: t1,
      exit1: t2,
      entry2: t3,
      exit2: t4,
      nextAction: null,
      completed: true,
    });
  });

  it("ignores rows in the wrong order", () => {
    const state = buildState([row(2, t3, t4)]);
    expect(state.entry1).toBeNull();
    expect(state.nextAction).toBe("entry1");
  });
});

describe("isPresentNow", () => {
  it("is false before any entry", () => {
    expect(isPresentNow(buildState([]))).toBe(false);
  });

  it("is true after entry1 and false once exit1 is recorded", () => {
    expect(isPresentNow(buildState([row(1, t1, null)]))).toBe(true);
    expect(isPresentNow(buildState([row(1, t1, t2)]))).toBe(false);
  });

  it("is true again after the second entry and false after exit2", () => {
    expect(
      isPresentNow(buildState([row(1, t1, t2), row(2, t3, null)])),
    ).toBe(true);
    expect(
      isPresentNow(buildState([row(1, t1, t2), row(2, t3, t4)])),
    ).toBe(false);
  });
});

describe("stateToPublicRow", () => {
  it("keeps identity fields and flattens punch times", () => {
    const row2 = stateToPublicRow(
      {
        ref: "s1",
        firstName: "علی",
        lastName: "رضایی",
        seatNo: 12,
        sortKey: "rezaei ali",
      },
      buildState([row(1, t1, t2)]),
    );

    expect(row2).toEqual({
      ref: "s1",
      firstName: "علی",
      lastName: "رضایی",
      seatNo: 12,
      sortKey: "rezaei ali",
      entry1: t1,
      exit1: t2,
      entry2: null,
      exit2: null,
      entry1Status: "approved",
      exit1Status: "approved",
      entry2Status: null,
      exit2Status: null,
    });
  });
});

describe("working hours", () => {
  it("rejects every time when the day is disabled", () => {
    expect(
      isWithinWorkHours({ enabled: false, start: "07:00", end: "20:00" }, "03:00"),
    ).toBe(false);
  });

  it("accepts the whole window including both boundaries", () => {
    const day = { enabled: true, start: "07:00", end: "20:00" };
    expect(isWithinWorkHours(day, "07:00")).toBe(true);
    expect(isWithinWorkHours(day, "12:30")).toBe(true);
    expect(isWithinWorkHours(day, "06:59")).toBe(false);
    expect(isWithinWorkHours(day, "20:00")).toBe(true);
    expect(isWithinWorkHours(day, "20:01")).toBe(false);
  });

  it("treats 24:00 as the end of the day, not the start", () => {
    const day = { enabled: true, start: "07:00", end: "24:00" };
    expect(isWithinWorkHours(day, "23:59")).toBe(true);
    expect(isWithinWorkHours(day, "00:00")).toBe(false);
    expect(isWithinWorkHours(day, "24:00")).toBe(true);
  });
});

describe("pending approval", () => {
  it("treats a pending entry as not yet punched", () => {
    const state = buildState([
      { slot: 1, entryAt: t1, exitAt: null, entryStatus: "pending" },
    ]);
    expect(state.entry1).toBeNull();
    expect(state.nextAction).toBeNull();
    expect(state.pendingAction).toBe("entry1");
    expect(state.completed).toBe(false);
  });

  it("treats a pending exit as not yet left, keeping the member present", () => {
    const state = buildState([
      { slot: 1, entryAt: t1, exitAt: t2, entryStatus: "approved", exitStatus: "pending" },
    ]);
    expect(state.entry1).toBe(t1);
    expect(state.exit1).toBeNull();
    expect(state.pendingAction).toBe("exit1");
    expect(isPresentNow(state)).toBe(true);
  });

  it("offers the next action again after a pending event is cleared", () => {
    const state = buildState([{ slot: 1, entryAt: t1, exitAt: null }]);
    expect(state.pendingAction).toBeNull();
    expect(state.nextAction).toBe("exit1");
  });

  it("labels the pending state", () => {
    const state = buildState([
      { slot: 1, entryAt: t1, exitAt: null, entryStatus: "pending" },
    ]);
    expect(attendanceStatusLabel(state).label).toBe("در انتظار تایید");
  });
});

describe("labels", () => {
  it("labels the next action in Persian", () => {
    expect(nextActionLabel("exit1")).toBe("خروج");
    expect(nextActionLabel(null)).toBe("تکمیل شده");
  });

  it("derives status labels and tones", () => {
    expect(attendanceStatusLabel(buildState([])).tone).toBe("empty");
    expect(attendanceStatusLabel(buildState([row(1, t1, null)])).tone).toBe(
      "progress",
    );
    expect(attendanceStatusLabel(buildState([row(1, t1, t2)])).tone).toBe(
      "progress",
    );
    expect(
      attendanceStatusLabel(buildState([row(1, t1, t2), row(2, t3, t4)])).tone,
    ).toBe("complete");
  });
});
