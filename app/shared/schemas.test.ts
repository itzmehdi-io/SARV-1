import { describe, expect, it } from "vitest";
import { SUPPORT_TICKET_CATEGORIES, WORK_DAYS } from "./constants";
import {
  adminCreateSchema,
  attendanceCreateSchema,
  attendanceUpdateSchema,
  loginSchema,
  punchSchema,
  registrationRequestSchema,
  settingsSchema,
  studentCreateSchema,
  studentUpdateSchema,
  supportTicketCreateSchema,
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

describe("Persian and Arabic digit normalization in schemas", () => {
  it("normalizes seat, national ID and phone digits on member creation", () => {
    const parsed = studentCreateSchema.parse({
      nationalId: "۰۰۱۲۳۴۵۶۷۸",
      firstName: "علی",
      lastName: "رضایی",
      phone: "۰۹۱۲۳۴۵۶۷۸۹",
      grade: "",
      school: "",
      seatNo: "۱۵۸",
    });
    expect(parsed.nationalId).toBe("0012345678");
    expect(parsed.phone).toBe("09123456789");
    expect(parsed.seatNo).toBe(158);
  });

  it("treats a blank seat as no seat yet on member creation and edit", () => {
    const base = {
      nationalId: "0012345678",
      firstName: "علی",
      lastName: "رضایی",
      phone: "",
      grade: "",
      school: "",
    };
    expect(studentCreateSchema.parse({ ...base, seatNo: "" }).seatNo).toBe(0);
    expect(studentCreateSchema.parse({ ...base }).seatNo).toBe(0);
    expect(
      studentUpdateSchema.parse({
        firstName: base.firstName,
        lastName: base.lastName,
        phone: "",
        grade: "",
        school: "",
        seatNo: "  ",
      }).seatNo,
    ).toBe(0);
    // A filled seat must still be valid; explicit zero is not a seat.
    expect(studentCreateSchema.safeParse({ ...base, seatNo: "0" }).success).toBe(false);
    expect(studentCreateSchema.safeParse({ ...base, seatNo: "-3" }).success).toBe(false);
    expect(studentCreateSchema.safeParse({ ...base, seatNo: "abc" }).success).toBe(false);
  });

  it("accepts Arabic-Indic digits for registration seat numbers", () => {
    expect(registrationRequestSchema.parse({ seatNo: "١٥٨" }).seatNo).toBe(158);
  });

  it("normalizes digits in dates and times", () => {
    const parsed = attendanceCreateSchema.parse({
      studentId: "s1",
      date: "۲۰۲۶-۱۲-۱۸",
      entryTime: "۰۸:۳۰",
      exitTime: "١٦:٤٥",
    });
    expect(parsed.date).toBe("2026-12-18");
    expect(parsed.entryTime).toBe("08:30");
    expect(parsed.exitTime).toBe("16:45");
  });

  it("normalizes admin usernames and settings day/hour fields", () => {
    const admin = adminCreateSchema.parse({
      username: "Admin۱۲۳",
      displayName: "مدیر",
      password: "secret1234",
      confirmPassword: "secret1234",
    });
    expect(admin.username).toBe("admin123");

    const workHours = Object.fromEntries(
      WORK_DAYS.map((day) => [
        day.key,
        { enabled: true, start: "۰۸:۰۰", end: "۱۶:۰۰" },
      ]),
    );
    const settings = settingsSchema.parse({
      campName: "کمپ سرو",
      timezone: "Asia/Tehran",
      grades: ["اول"],
      requireAttendanceApproval: false,
      studentSessionDays: "۳۰",
      adminSessionHours: "۲۴",
      workHours,
      orgName: "سرو",
      orgLogo: null,
    });
    expect(settings.studentSessionDays).toBe(30);
    expect(settings.adminSessionHours).toBe(24);
    expect(settings.paymentCardNumber).toBe("");
    expect(settings.paymentCardHolder).toBe("");
    expect(settings.paymentSheba).toBe("");
  });

  it("normalizes and validates the payment card settings", () => {
    const workHours = Object.fromEntries(
      WORK_DAYS.map((day) => [
        day.key,
        { enabled: true, start: "08:00", end: "16:00" },
      ]),
    );
    const base = {
      campName: "کمپ سرو",
      timezone: "Asia/Tehran",
      grades: ["اول"],
      requireAttendanceApproval: false,
      studentSessionDays: "۳۰",
      adminSessionHours: "۲۴",
      workHours,
      orgName: "سرو",
      orgLogo: null,
    };
    const settings = settingsSchema.parse({
      ...base,
      paymentCardNumber: "۶۱۰۴ ۳۳۱۲ ۳۴۵۶ ۷۸۹۰",
      paymentCardHolder: "  علی رضایی  ",
      paymentSheba: "ir43 0120 0000 0000 0000 0000 01",
    });
    expect(settings.paymentCardNumber).toBe("6104331234567890");
    expect(settings.paymentCardHolder).toBe("علی رضایی");
    expect(settings.paymentSheba).toBe("IR430120000000000000000001");

    const invalid = settingsSchema.safeParse({
      ...base,
      paymentCardNumber: "610433123456789",
    });
    expect(invalid.success).toBe(false);

    const invalidSheba = settingsSchema.safeParse({
      ...base,
      paymentSheba: "IR4301200000",
    });
    expect(invalidSheba.success).toBe(false);

    // 16 digits but a bad Luhn check digit (one-digit typo / fake number).
    for (const paymentCardNumber of [
      "6104331234567891",
      "6037000000000000",
    ]) {
      expect(
        settingsSchema.safeParse({ ...base, paymentCardNumber }).success,
      ).toBe(false);
    }

    // Full shape but a bad IBAN mod-97 check digit.
    expect(
      settingsSchema.safeParse({
        ...base,
        paymentSheba: "IR430120000000000000000002",
      }).success,
    ).toBe(false);
  });
});

describe("login remember-me flag", () => {
  it("accepts an optional boolean remember flag", () => {
    const base = { username: "admin", password: "secret" };
    expect(loginSchema.parse(base).remember).toBeUndefined();
    expect(loginSchema.parse({ ...base, remember: true }).remember).toBe(true);
    expect(loginSchema.parse({ ...base, remember: false }).remember).toBe(
      false,
    );
  });
});

describe("support ticket categories", () => {
  it("no longer offers the technical support category", () => {
    expect(SUPPORT_TICKET_CATEGORIES).not.toContain("پشتیبانی فنی");
    expect(
      supportTicketCreateSchema.safeParse({
        category: "پشتیبانی فنی",
        subject: "موضوع",
        body: "متن پیام آزمایشی",
      }).success,
    ).toBe(false);
    expect(
      supportTicketCreateSchema.safeParse({
        category: "عمومی",
        subject: "موضوع",
        body: "متن پیام آزمایشی",
      }).success,
    ).toBe(true);
  });
});
