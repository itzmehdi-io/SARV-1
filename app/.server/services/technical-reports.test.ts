import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionUser, StudentSessionUser } from "~/shared/types";

/**
 * Developer-only technical issue reports filed from the account menu. Any
 * signed-in user may open one, but only a developer can list, read, reply to,
 * close or delete reports, and they never appear in the support ticket queues.
 */

let env: typeof import("../env").env;
let service: typeof import("./technical-reports");
let support: typeof import("./support-tickets");

let seq = 0;

function student(id: string): StudentSessionUser {
  return {
    role: "student",
    sessionId: `session-${id}`,
    studentId: id,
    username: id,
    firstName: "سارا",
    lastName: "محمدی",
    nationalId: id,
    seatNo: 12,
    isDefaultPassword: false,
    membershipStart: null,
    membershipEnd: null,
    cardToken: null,
  };
}

const developer: AdminSessionUser = {
  role: "admin",
  sessionId: "admin-session-dev",
  adminId: "admin-dev",
  username: "dev",
  displayName: "توسعه‌دهنده تست",
  adminRole: "developer",
  adminRoles: ["developer"],
  isPrimary: false,
  isDeveloper: true,
};

const regularAdmin: AdminSessionUser = {
  ...developer,
  sessionId: "admin-session-regular",
  adminId: "admin-regular",
  username: "admin",
  displayName: "مدیر تست",
  adminRole: "admin",
  adminRoles: ["مدیر"],
  isPrimary: false,
  isDeveloper: false,
};

const owner: AdminSessionUser = {
  ...developer,
  sessionId: "admin-session-owner",
  adminId: "admin-owner",
  username: "owner",
  displayName: "مدیر اصلی",
  adminRole: "owner",
  adminRoles: ["owner"],
  isPrimary: true,
  isDeveloper: false,
};

async function makeStudent(): Promise<string> {
  seq += 1;
  const id = `tech-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at)
     VALUES (?, ?, 'سارا', 'محمدی', 'سارا محمدی', 'محمدی سارا', ?, 1, ?, ?)`,
  )
    .bind(id, String(4000000000 + seq), 100 + seq, now, now)
    .run();
  return id;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  service = await import("./technical-reports");
  support = await import("./support-tickets");
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

describe("technical issue reports", () => {
  it("lets a member file a report that is unread and open for developers", async () => {
    const studentId = await makeStudent();
    const result = await service.createTechnicalReport({
      actor: student(studentId),
      subject: "  خطای ثبت خروج  ",
      body: "  هنگام ثبت خروج پیام خطا نمایش داده می‌شود.  ",
      ip: "127.0.0.1",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const reports = await service.listTechnicalReportsForDeveloper();
    const report = reports.find((item) => item.id === result.data.id)!;
    expect(report).toMatchObject({
      code: "1001",
      reporterRole: "student",
      reporterId: studentId,
      reporterName: "سارا محمدی",
      subject: "خطای ثبت خروج",
      status: "open",
    });
    expect(report.messages).toHaveLength(1);
    expect(report.messages[0]).toMatchObject({
      senderRole: "reporter",
      senderName: "سارا محمدی",
      body: "هنگام ثبت خروج پیام خطا نمایش داده می‌شود.",
    });
    expect(await service.getTechnicalReportCounts()).toEqual({
      open: 1,
      unread: 1,
    });
    expect(await service.countUnreadTechnicalReportsForDeveloper()).toBe(1);

    // Technical reports do not leak into the normal support ticket queues.
    expect(await support.countOpenTickets()).toBe(0);
    expect(await support.listTicketsForAdmin()).toEqual([]);
    expect(await support.listTicketsForStudent(studentId)).toEqual([]);

    const audit = await env.DB.prepare(
      "SELECT action, target_id FROM audit_logs WHERE target_id = ?",
    )
      .bind(result.data.id)
      .all<{ action: string; target_id: string }>();
    expect(audit.results).toEqual([
      { action: "technical_report.create", target_id: result.data.id },
    ]);
  });

  it("records reports filed by admins with the admin reporter role", async () => {
    const result = await service.createTechnicalReport({
      actor: owner,
      subject: "ایده برای گزارش",
      body: "می‌خواهم ستون جدیدی به گزارش اضافه شود.",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const report = (
      await service.listTechnicalReportsForDeveloper()
    ).find((item) => item.id === result.data.id)!;
    expect(report.reporterRole).toBe("admin");
    expect(report.reporterId).toBe(owner.adminId);
    expect(report.reporterName).toBe(owner.displayName);
  });

  it("denies non-developer admins every report action", async () => {
    const studentId = await makeStudent();
    const created = await service.createTechnicalReport({
      actor: student(studentId),
      subject: "فقط توسعه‌دهنده",
      body: "این گزارش باید فقط توسط توسعه‌دهنده دیده شود.",
    });
    if (!created.ok) throw new Error("create failed");
    const reportId = created.data.id;
    const unreadBefore = await service.countUnreadTechnicalReportsForDeveloper();

    expect(
      await service.markTechnicalReportAsRead({
        reportId,
        admin: regularAdmin,
      }),
    ).toBe(false);
    expect(
      await service.replyToTechnicalReport({
        reportId,
        body: "تلاش مدیر عادی",
        admin: regularAdmin,
      }),
    ).toEqual({
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند به گزارش‌های فنی پاسخ دهد.",
    });
    expect(
      await service.setTechnicalReportStatus({
        reportId,
        status: "done",
        admin: regularAdmin,
      }),
    ).toEqual({
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند وضعیت گزارش فنی را تغییر دهد.",
    });
    expect(
      await service.deleteTechnicalReport({ reportId, admin: regularAdmin }),
    ).toEqual({
      ok: false,
      error: "فقط مدیر اصلی یا توسعه‌دهنده می‌تواند گزارش فنی را حذف کند.",
    });

    expect(await service.countUnreadTechnicalReportsForDeveloper()).toBe(
      unreadBefore,
    );
    expect(
      (await service.listTechnicalReportsForDeveloper()).find(
        (item) => item.id === reportId,
      )?.messages,
    ).toHaveLength(1);
  });

  it("supports developer read receipts, replies, closing and deleting", async () => {
    const studentId = await makeStudent();
    const created = await service.createTechnicalReport({
      actor: student(studentId),
      subject: "پیگیری گزارش",
      body: "شرح اولیه مشکل فنی.",
    });
    if (!created.ok) throw new Error("create failed");
    const reportId = created.data.id;
    const unreadBeforeRead =
      await service.countUnreadTechnicalReportsForDeveloper();
    const countsBeforeClose = await service.getTechnicalReportCounts();

    expect(
      await service.markTechnicalReportAsRead({
        reportId,
        admin: developer,
      }),
    ).toBe(true);
    expect(await service.countUnreadTechnicalReportsForDeveloper()).toBe(
      unreadBeforeRead - 1,
    );

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    expect(
      await service.replyToTechnicalReport({
        reportId,
        body: "  مشکل بررسی شد و در حال رفع است.  ",
        admin: developer,
      }),
    ).toEqual({ ok: true });
    let report = (
      await service.listTechnicalReportsForDeveloper()
    ).find((item) => item.id === reportId)!;
    expect(report.status).toBe("waiting");
    expect(report.messages.map((message) => message.senderRole)).toEqual([
      "reporter",
      "developer",
    ]);
    expect(report.messages[1]?.body).toBe("مشکل بررسی شد و در حال رفع است.");

    vi.setSystemTime(new Date("2026-12-22T10:20:00.000Z"));
    expect(
      await service.setTechnicalReportStatus({
        reportId,
        status: "done",
        admin: developer,
      }),
    ).toEqual({ ok: true });
    report = (await service.listTechnicalReportsForDeveloper()).find(
      (item) => item.id === reportId,
    )!;
    expect(report.status).toBe("done");
    expect(report.closedAt).not.toBeNull();
    expect(await service.getTechnicalReportCounts()).toEqual({
      open: countsBeforeClose.open - 1,
      unread: unreadBeforeRead - 1,
    });

    // A closed report refuses replies until reopened.
    expect(
      await service.replyToTechnicalReport({
        reportId,
        body: "پاسخ بعد از بستن",
        admin: developer,
      }),
    ).toEqual({ ok: false, error: "این گزارش بسته شده است." });

    expect(
      await service.setTechnicalReportStatus({
        reportId,
        status: "open",
        admin: developer,
      }),
    ).toEqual({ ok: true });
    report = (await service.listTechnicalReportsForDeveloper()).find(
      (item) => item.id === reportId,
    )!;
    expect(report.status).toBe("open");
    expect(report.closedAt).toBeNull();

    // Deletion is only allowed for closed reports.
    expect(
      await service.deleteTechnicalReport({ reportId, admin: developer }),
    ).toEqual({
      ok: false,
      error: "ابتدا گزارش را ببندید، سپس آن را حذف کنید.",
    });
    await service.setTechnicalReportStatus({
      reportId,
      status: "done",
      admin: developer,
    });
    expect(
      await service.deleteTechnicalReport({ reportId, admin: developer }),
    ).toEqual({ ok: true });
    expect(
      (await service.listTechnicalReportsForDeveloper()).find(
        (item) => item.id === reportId,
      ),
    ).toBeUndefined();
    const remainingMessages = await env.DB.prepare(
      "SELECT COUNT(*) AS count FROM technical_report_messages WHERE report_id = ?",
    )
      .bind(reportId)
      .first<{ count: number }>();
    expect(Number(remainingMessages?.count ?? 0)).toBe(0);
  });

  it("lets the primary admin handle technical reports like a developer", async () => {
    const studentId = await makeStudent();
    const created = await service.createTechnicalReport({
      actor: student(studentId),
      subject: "گزارش برای مدیر اصلی",
      body: "مدیر اصلی باید به همه بخش‌ها دسترسی داشته باشد.",
    });
    if (!created.ok) throw new Error("create failed");
    const reportId = created.data.id;

    expect(
      await service.markTechnicalReportAsRead({
        reportId,
        admin: owner,
      }),
    ).toBe(true);
    expect(
      await service.replyToTechnicalReport({
        reportId,
        body: "پاسخ مدیر اصلی",
        admin: owner,
      }),
    ).toEqual({ ok: true });
    expect(
      await service.setTechnicalReportStatus({
        reportId,
        status: "done",
        admin: owner,
      }),
    ).toEqual({ ok: true });
    expect(
      await service.deleteTechnicalReport({ reportId, admin: owner }),
    ).toEqual({ ok: true });
  });

  it("exposes a technical report in the reporter's tickets only after a staff reply", async () => {
    const studentId = await makeStudent();
    const otherId = await makeStudent();
    const reporter = student(studentId);
    const created = await service.createTechnicalReport({
      actor: reporter,
      subject: "مشکل در پنل",
      body: "شرح کامل مشکل در پنل کاربری",
    });
    if (!created.ok) throw new Error("create failed");
    const reportId = created.data.id;
    const ticketId = `technical:${reportId}`;

    // Before any developer/owner reply the report is hidden from tickets.
    expect(await support.listTicketsForStudent(studentId)).toEqual([]);
    expect(await support.countWaitingTicketsForStudent(studentId)).toBe(0);
    expect(
      await service.replyToTechnicalReportAsReporter({
        reportId,
        body: "پاسخ زودهنگام",
        student: reporter,
      }),
    ).toEqual({ ok: false, error: "گزارش پیدا نشد." });

    vi.setSystemTime(new Date("2026-12-22T10:05:00.000Z"));
    expect(
      await service.replyToTechnicalReport({
        reportId,
        body: "مشکل بررسی و برطرف شد.",
        admin: developer,
      }),
    ).toEqual({ ok: true });

    const tickets = await support.listTicketsForStudent(studentId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      id: ticketId,
      subject: "مشکل در پنل",
      category: "گزارش فنی",
      status: "waiting",
    });
    expect(
      tickets[0]?.messages.map((message) => ({
        role: message.senderRole,
        body: message.body,
      })),
    ).toEqual([
      { role: "student", body: "شرح کامل مشکل در پنل کاربری" },
      { role: "admin", body: "مشکل بررسی و برطرف شد." },
    ]);
    // Other members never see someone else's technical report.
    expect(await support.listTicketsForStudent(otherId)).toEqual([]);
    expect(await support.countWaitingTicketsForStudent(studentId)).toBe(1);
    expect(
      await service.markTechnicalReportAsReadForReporter({
        reportId,
        studentId: otherId,
      }),
    ).toBe(false);
    expect(
      await service.markTechnicalReportAsReadForReporter({
        reportId,
        studentId,
      }),
    ).toBe(true);
    expect(await support.countWaitingTicketsForStudent(studentId)).toBe(0);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    expect(
      await service.replyToTechnicalReportAsReporter({
        reportId,
        body: "پاسخ عضو به توسعه‌دهنده",
        student: reporter,
      }),
    ).toEqual({ ok: true });
    const updated = (await support.listTicketsForStudent(studentId))[0];
    expect(updated?.status).toBe("open");
    expect(updated?.messages.at(-1)).toMatchObject({
      senderRole: "student",
      body: "پاسخ عضو به توسعه‌دهنده",
    });
    expect(await support.countWaitingTicketsForStudent(studentId)).toBe(0);
    const developerView = (
      await service.listTechnicalReportsForDeveloper()
    ).find((item) => item.id === reportId)!;
    expect(developerView.status).toBe("open");
    expect(developerView.messages).toHaveLength(3);
    expect(
      await service.replyToTechnicalReportAsReporter({
        reportId,
        body: "تلاش عضو دیگر",
        student: student(otherId),
      }),
    ).toEqual({ ok: false, error: "گزارش پیدا نشد." });
  });
});
