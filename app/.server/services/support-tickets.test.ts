import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { AdminSessionUser, StudentSessionUser } from "~/shared/types";

/**
 * Support tickets keep a member ↔ admin conversation. Members only ever see
 * their own tickets, replies move the ticket between the two queues, and a
 * closed ticket must be reopened before another message can be added.
 */

let env: typeof import("../env").env;
let createTicket: typeof import("./support-tickets").createTicket;
let listTicketsForStudent: typeof import("./support-tickets").listTicketsForStudent;
let listTicketsForAdmin: typeof import("./support-tickets").listTicketsForAdmin;
let countOpenTickets: typeof import("./support-tickets").countOpenTickets;
let countWaitingTicketsForStudent: typeof import("./support-tickets").countWaitingTicketsForStudent;
let markTicketAsRead: typeof import("./support-tickets").markTicketAsRead;
let replyToTicket: typeof import("./support-tickets").replyToTicket;
let setTicketStatus: typeof import("./support-tickets").setTicketStatus;

let seq = 0;

const admin: AdminSessionUser = {
  role: "admin",
  sessionId: "admin-session",
  adminId: "admin-1",
  username: "admin",
  displayName: "مدیر تست",
  adminRole: "owner",
  isPrimary: true,
};

function student(id: string): StudentSessionUser {
  return {
    role: "student",
    sessionId: `session-${id}`,
    studentId: id,
    username: id,
    firstName: "علی",
    lastName: "احمدی",
    nationalId: id,
    seatNo: 101,
    isDefaultPassword: false,
    membershipStart: null,
    membershipEnd: null,
    cardToken: null,
  };
}

async function makeStudent(): Promise<string> {
  seq += 1;
  const id = `support-student-${seq}`;
  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO students
       (id, national_id, first_name, last_name, name_norm, name_sort_key,
        seat_no, is_active, created_at, updated_at)
     VALUES (?, ?, 'علی', 'احمدی', 'علی احمدی', 'احمدی علی', ?, 1, ?, ?)`,
  )
    .bind(id, String(3000000000 + seq), 100 + seq, now, now)
    .run();
  return id;
}

beforeAll(async () => {
  process.env.DATABASE_PATH = ":memory:";
  ({ env } = await import("../env"));
  const { migrate } = await import("../db/migrate");
  await migrate(env.DB);
  ({
    createTicket,
    listTicketsForStudent,
    listTicketsForAdmin,
    countOpenTickets,
    countWaitingTicketsForStudent,
    markTicketAsRead,
    replyToTicket,
    setTicketStatus,
  } = await import("./support-tickets"));
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-22T10:00:00.000Z"));
});

describe("support tickets", () => {
  it("creates a ticket with its first message and an audit entry", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "  مشکل ورود  ",
      body: "  هنگام ثبت ورود خطا می‌دهد.  ",
      ip: "127.0.0.1",
    });

    const tickets = await listTicketsForStudent(studentId);
    expect(tickets).toHaveLength(1);
    expect(tickets[0]).toMatchObject({
      id: ticketId,
      subject: "مشکل ورود",
      status: "open",
      studentId,
      studentName: "علی احمدی",
    });
    expect(tickets[0].messages).toHaveLength(1);
    expect(tickets[0].messages[0]).toMatchObject({
      senderRole: "student",
      senderName: "علی احمدی",
      body: "هنگام ثبت ورود خطا می‌دهد.",
    });

    const audit = await env.DB.prepare(
      "SELECT action, target_id FROM audit_logs WHERE target_id = ?",
    )
      .bind(ticketId)
      .all<{ action: string; target_id: string }>();
    expect(audit.results).toEqual([
      { action: "support_ticket.create", target_id: ticketId },
    ]);
  });

  it("moves a ticket between queues as each side replies", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "سؤال",
      body: "سلام، یک سؤال دارم.",
    });
    expect(await countOpenTickets()).toBeGreaterThan(0);

    vi.setSystemTime(new Date("2026-12-22T10:05:00.000Z"));
    const adminReply = await replyToTicket({
      ticketId,
      body: "سلام، بفرمایید.",
      admin,
    });
    expect(adminReply).toEqual({ ok: true });
    expect(
      (await listTicketsForAdmin()).find((t) => t.id === ticketId)?.status,
    ).toBe("waiting");
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    vi.setSystemTime(new Date("2026-12-22T10:10:00.000Z"));
    const memberReply = await replyToTicket({
      ticketId,
      body: "ممنون، مشکل حل شد.",
      student: student(studentId),
    });
    expect(memberReply).toEqual({ ok: true });
    const ticket = (await listTicketsForStudent(studentId))[0];
    expect(ticket.status).toBe("open");
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);
    expect(ticket.messages.map((m) => m.senderRole)).toEqual([
      "student",
      "admin",
      "student",
    ]);
  });

  it("clears the unread badges when each side reads the ticket", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "وضعیت تیکت",
      body: "لطفا وضعیت تیکت من را بررسی کنید.",
    });

    const openBefore = await countOpenTickets();
    expect(openBefore).toBeGreaterThan(0);
    expect(await markTicketAsRead({ ticketId, admin })).toBe(true);
    expect(await countOpenTickets()).toBe(openBefore - 1);

    // The member still has nothing waiting until the admin answers.
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);
    await replyToTicket({ ticketId, body: "پاسخ مدیر", admin });
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    // Another member cannot clear this ticket's badge.
    const otherId = await makeStudent();
    const markRead = (id: string) =>
      markTicketAsRead({ ticketId, student: student(id) });
    expect(await markRead(otherId)).toBe(false);
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);

    expect(await markRead(studentId)).toBe(true);
    expect(await countWaitingTicketsForStudent(studentId)).toBe(0);

    // A new admin reply makes it unread for the member again.
    vi.setSystemTime(new Date("2026-12-22T10:20:00.000Z"));
    await replyToTicket({ ticketId, body: "پیگیری دوباره", admin });
    expect(await countWaitingTicketsForStudent(studentId)).toBe(1);
  });

  it("keeps tickets private to their owner", async () => {
    const ownerId = await makeStudent();
    const otherId = await makeStudent();
    const ticketId = await createTicket({
      student: student(ownerId),
      subject: "خصوصی",
      body: "این پیام فقط برای صاحب تیکت است.",
    });

    expect(await listTicketsForStudent(otherId)).toHaveLength(0);
    const denied = await replyToTicket({
      ticketId,
      body: "تلاش برای پاسخ",
      student: student(otherId),
    });
    expect(denied.ok).toBe(false);
    expect((await listTicketsForStudent(ownerId))[0].messages).toHaveLength(1);
  });

  it("closes a ticket and refuses replies until it is reopened", async () => {
    const studentId = await makeStudent();
    const ticketId = await createTicket({
      student: student(studentId),
      subject: "بسته شدن",
      body: "متن اولیه تیکت.",
    });

    expect(await setTicketStatus({ ticketId, status: "done", admin })).toBe(
      true,
    );
    const closed = (await listTicketsForStudent(studentId))[0];
    expect(closed.status).toBe("done");
    expect(closed.closedAt).not.toBeNull();

    const blocked = await replyToTicket({
      ticketId,
      body: "پاسخ بعد از بستن",
      admin,
    });
    expect(blocked).toEqual({ ok: false, error: "این تیکت بسته شده است." });

    expect(await setTicketStatus({ ticketId, status: "open", admin })).toBe(
      true,
    );
    const reopened = (await listTicketsForStudent(studentId))[0];
    expect(reopened.status).toBe("open");
    expect(reopened.closedAt).toBeNull();
  });
});
